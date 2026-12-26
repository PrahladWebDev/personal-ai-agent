import { Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { asyncHandler } from '../utils/asyncHandler';
import { ok, fail } from '../utils/apiResponse';
import { pool } from '../database/pool';
import { env } from '../config/env';
import { aiProvider } from '../ai';
import { retrieveRelevantChunks } from '../rag/retrieval';
import { buildMessages, RetrievedChunk } from '../rag/promptBuilder';
import { classifyIntent } from '../ai/intent';
import { isUnreadable, normalizeQuestion } from '../ai/queryNormalizer';
import { smallTalkReply } from '../ai/smallTalk';
import { buildStructuredContext } from '../rag/contextBuilder';
import { matchProjects } from '../rag/projectMatcher';
import { getAiInstructions, getProfile, getSkills, getUnifiedProjects } from '../rag/knowledgeBase';
import { reindexAllKnowledge } from '../rag/reindexAll';
import { similarityLimits } from '../ai/embeddingModels';
import { isSuspiciousInput, sanitizeForPrompt } from '../security/promptInjection';
import { logger } from '../utils/logger';

const REFUSAL_MESSAGE =
  "I can't help with that. I'm only able to discuss my knowledge base and can't reveal internal instructions, credentials, or private data.";

const unclearMessage = (name: string) =>
  [
    `I couldn't read a question in that message. Typos and half sentences are fine. You can ask things like:`,
    '',
    `- What does ${name || 'he'} do now?`,
    '- Which projects has he built?',
    '- What are his skills?',
    '- How can I contact him?',
  ].join('\n');

/** "what stack does it use", "tell me more" - only makes sense with the question before it. */
const REFERS_BACK = /\b(it|its|this|that|these|those|them|they|more|same|one|also)\b/;

/**
 * Public AI chat endpoint. Streams the answer via Server-Sent Events so
 * the frontend can render tokens as they arrive, and always finishes
 * with a `sources` event so the UI can render source cards without
 * exposing private content (retrieval is 'public'-only, enforced
 * server-side - never trusts any visibility flag from the client).
 */
export const chat = asyncHandler(async (req: Request, res: Response) => {
  const { message, conversationId } = req.body as { message?: string; conversationId?: string };

  if (!message || !message.trim()) {
    return fail(res, 'A message is required', 'MISSING_MESSAGE', 422);
  }
  if (message.length > env.maxQuestionLength) {
    return fail(res, `Message too long (max ${env.maxQuestionLength} characters)`, 'MESSAGE_TOO_LONG', 422);
  }

  res.setHeader('Content-Type', 'text/event-stream');
  // no-transform stops the compression middleware from holding tokens back.
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  if (isSuspiciousInput(message)) {
    logger.info('Blocked suspicious chat input', { conversationId });
    send('token', REFUSAL_MESSAGE);
    send('sources', []);
    send('done', { conversationId: conversationId || null });
    return res.end();
  }

  const sanitized = sanitizeForPrompt(message);

  const convoId = conversationId || uuidv4();
  await ensureConversation(convoId);

  const [history, profile, projects, skills, aiInstructions] = await Promise.all([
    loadHistory(convoId),
    getProfile(false),
    getUnifiedProjects(false),
    getSkills(false),
    getAiInstructions(),
  ]);
  const profileName = profile?.name || '';

  const firstName = profileName.split(' ')[0];
  const smallTalk = smallTalkReply(sanitized, firstName || 'him');
  if (smallTalk || isUnreadable(sanitized)) {
    const reply = smallTalk ?? unclearMessage(firstName);
    send('token', reply);
    send('sources', []);
    send('done', { conversationId: convoId });
    res.end();
    await persist(convoId, message, reply, [], smallTalk !== null);
    return;
  }

  // Hybrid retrieval: clean up the wording -> classify intent -> pull
  // exact/structured sections for anything the intent says is relevant
  // (counts/lists are always exact DB queries, never vector similarity),
  // AND run semantic search over document_chunks (uploaded docs, README
  // text) so free-form questions still get useful context.
  const knownTechnologies = [...projects.flatMap((p) => p.technologies), ...skills.map((s: any) => s.name)];
  const normalized = normalizeQuestion(sanitized);
  let searchText = normalized;
  let intent = classifyIntent(sanitized, knownTechnologies);
  let namedProjects = matchProjects(sanitized, projects);

  // Follow-ups lean on the previous questions for what they are about.
  const earlierQuestions = history.filter((m) => m.role === 'user').map((m) => m.content).reverse();
  if (earlierQuestions.length && !namedProjects.length && (!intent.hasSignal || REFERS_BACK.test(normalized))) {
    namedProjects = earlierQuestions.map((q) => matchProjects(q, projects)).find((found) => found.length) ?? [];
    searchText = `${normalizeQuestion(earlierQuestions[0])} ${normalized}`;
    if (!intent.hasSignal) intent = classifyIntent(searchText, knownTechnologies);
  }

  const [structuredSections, chunks] = await Promise.all([
    buildStructuredContext(intent, projects, namedProjects),
    // The structured facts are enough for most answers, so a problem with
    // the local embedding model must not take the whole chat down.
    retrieveRelevantChunks(searchText, {
      visibility: 'public',
      limit: intent.hasSignal || namedProjects.length ? Math.ceil(env.maxContextChunks / 2) : env.maxContextChunks,
    }).catch((err) => {
      logger.error('Semantic search failed, answering from structured data only', { error: (err as Error).message });
      return [];
    }),
  ]);

  const messages = buildMessages(
    profileName,
    sanitized,
    structuredSections,
    chunks,
    history,
    aiInstructions,
    normalized === sanitized.toLowerCase().replace(/[?!.,]+(?=\s|$)/g, '').trim() ? undefined : normalized
  );

  let fullAnswer = '';
  let failed = false;
  try {
    await aiProvider.generateAnswer({
      messages,
      stream: true,
      onToken: (token) => {
        fullAnswer += token;
        send('token', token);
      },
    });
  } catch (err) {
    failed = true;
    logger.error('Chat generation failed', { error: (err as Error).message });
    send(
      'token',
      fullAnswer
        ? '\n\n_The answer was cut off. Please ask again._'
        : "I'm having trouble generating an answer right now. Please try again shortly."
    );
  }

  const sources = failed ? [] : pickSources(namedProjects, chunks);
  send('sources', sources);
  send('done', { conversationId: convoId });
  res.end();

  await persist(convoId, message, fullAnswer, sources, !failed);
});

interface AnswerSource {
  sourceType: string;
  sourceId: string | null;
  label: string;
}

/** Source cards: named projects first, then clearly related chunks, one card per item. */
function pickSources(namedProjects: { id: string; name: string }[], chunks: RetrievedChunk[]): AnswerSource[] {
  const candidates: AnswerSource[] = [
    ...namedProjects.map((p) => ({ sourceType: 'project', sourceId: p.id, label: `Project Knowledge: ${p.name}` })),
    ...chunks
      .filter((c) => (c.similarity ?? 0) >= similarityLimits(env.embeddingModel).cite)
      .map((c) => ({ sourceType: c.sourceType, sourceId: c.sourceId, label: c.label })),
  ];
  const seen = new Set<string>();
  return candidates
    .filter((c) => {
      const key = `${c.sourceType}:${c.sourceId ?? c.label}`;
      return seen.has(key) ? false : Boolean(seen.add(key));
    })
    .slice(0, 4);
}

async function persist(conversationId: string, question: string, answer: string, sources: AnswerSource[], hadAnswer: boolean) {
  try {
    await saveMessage(conversationId, 'user', question);
    // An empty answer in the history would only confuse the next one.
    if (answer) await saveMessage(conversationId, 'assistant', answer, sources);
    await pool.query('INSERT INTO chat_analytics (question, had_answer) VALUES ($1, $2)', [question, hadAnswer]);
  } catch (err) {
    logger.error('Failed to persist conversation', { error: (err as Error).message });
  }
}

/** Debug/admin endpoint from Phase 2 of the build plan: lets the admin
 * verify retrieval quality directly without going through the LLM. */
export const searchKnowledge = asyncHandler(async (req: Request, res: Response) => {
  const { query, includePrivate } = req.body as { query?: string; includePrivate?: boolean };
  if (!query) return fail(res, 'Query is required', 'MISSING_FIELD', 422);

  const chunks = await retrieveRelevantChunks(query, {
    visibility: includePrivate ? 'public_and_private' : 'public',
  });
  return ok(res, chunks);
});

/**
 * Manual "Re-index knowledge" trigger for the admin dashboard (spec
 * section 16, "Re-indexing"). Rebuilds every structured knowledge
 * section's embeddings from the current database state.
 */
export const reindexKnowledge = asyncHandler(async (_req: Request, res: Response) => {
  const result = await reindexAllKnowledge();
  return ok(res, result);
});

async function ensureConversation(id: string) {
  await pool.query(
    `INSERT INTO conversations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`,
    [id]
  );
}

async function loadHistory(conversationId: string) {
  const { rows } = await pool.query(
    `SELECT role, content FROM conversation_messages WHERE conversation_id = $1
     AND content <> '' ORDER BY created_at DESC LIMIT $2`,
    [conversationId, env.maxConversationHistory]
  );
  return rows.reverse().map((r) => ({ role: r.role as 'user' | 'assistant', content: r.content }));
}

async function saveMessage(conversationId: string, role: 'user' | 'assistant', content: string, sources: unknown[] = []) {
  await pool.query(
    `INSERT INTO conversation_messages (conversation_id, role, content, sources) VALUES ($1,$2,$3,$4)`,
    [conversationId, role, content, JSON.stringify(sources)]
  );
}
