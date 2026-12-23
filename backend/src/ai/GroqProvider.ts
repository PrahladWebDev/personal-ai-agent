import { AIProvider, GenerateAnswerOptions } from './AIProvider';
import { env } from '../config/env';
import { getEmbedding } from './embeddings';
import { createThinkFilter } from './thinkFilter';
import { ApiError } from '../middleware/errorHandler';
import { logger } from '../utils/logger';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const REQUEST_TIMEOUT_MS = 45_000;

/**
 * Reasoning models think before they answer, and that thinking counts
 * towards the token limit. Left at the defaults, a long think can use the
 * whole limit and the visitor gets an empty or cut-off answer.
 */
function reasoningOptions(model: string): Record<string, unknown> {
  if (model.startsWith('openai/gpt-oss')) return { reasoning_effort: 'low', include_reasoning: false };
  if (model.startsWith('qwen/qwen3')) return { reasoning_format: 'hidden' };
  return {};
}

/**
 * Groq implementation of AIProvider. Uses the OpenAI-compatible chat
 * completions endpoint. Models are configured with GROQ_MODEL and
 * GROQ_FALLBACK_MODELS: when the main model is retired, rate limited, down
 * or returns nothing, the next one is tried before giving up.
 */
export class GroqProvider implements AIProvider {
  async generateAnswer(options: GenerateAnswerOptions): Promise<string> {
    if (!env.groqApiKey) {
      throw new ApiError('AI provider is not configured', 503, 'AI_NOT_CONFIGURED');
    }

    const models = Array.from(new Set([env.groqModel, ...env.groqFallbackModels]));
    let lastError: Error = new ApiError('AI provider returned an empty answer', 502, 'AI_PROVIDER_ERROR');

    for (const model of models) {
      let answer = '';
      try {
        await this.request(model, options, (text) => {
          answer += text;
          options.onToken?.(text);
        });
        if (answer.trim()) return answer;
        logger.warn('AI model returned an empty answer', { model });
      } catch (err) {
        lastError = err as Error;
        logger.warn('AI model failed', { model, error: lastError.message });
        // Text already on the visitor's screen can't be taken back, so a
        // second model must not start the answer again below it.
        if (answer) throw lastError;
      }
    }
    throw lastError;
  }

  private async request(model: string, options: GenerateAnswerOptions, onText: (text: string) => void): Promise<void> {
    const stream = Boolean(options.stream && options.onToken);
    const response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.groqApiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: options.messages,
        temperature: options.temperature ?? 0.2,
        max_completion_tokens: options.maxTokens ?? 2000,
        stream,
        ...reasoningOptions(model),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new ApiError(`AI provider request failed (${response.status}) ${detail.slice(0, 300)}`.trim(), 502, 'AI_PROVIDER_ERROR');
    }

    const filter = createThinkFilter(onText);
    if (stream && response.body) {
      await this.consumeStream(response.body, filter.push);
    } else {
      const data = (await response.json()) as any;
      filter.push(data.choices?.[0]?.message?.content ?? '');
    }
    filter.end();
  }

  private async consumeStream(body: ReadableStream<Uint8Array>, onToken: (token: string) => void): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const readLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return;
      const payload = trimmed.replace(/^data:\s*/, '');
      if (payload === '[DONE]') return;
      try {
        const token = JSON.parse(payload).choices?.[0]?.delta?.content;
        if (token) onToken(token);
      } catch {
        // ignore malformed SSE chunk
      }
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(readLine);
    }
    // The last line may arrive without a newline after it.
    readLine(buffer);
  }

  async generateEmbedding(text: string): Promise<number[]> {
    // Groq does not offer an embeddings endpoint; embeddings are generated
    // locally (see ai/embeddings.ts) so this delegates there. Kept on the
    // interface so callers don't need to know which provider does what.
    return getEmbedding(text);
  }
}
