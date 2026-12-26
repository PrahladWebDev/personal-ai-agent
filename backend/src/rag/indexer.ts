import { createHash } from 'crypto';
import { pool } from '../database/pool';
import { env } from '../config/env';
import { chunkText } from './chunker';
import { getEmbedding, getEmbeddings, toVectorLiteral } from '../ai/embeddings';
import { FIRST_MODEL } from '../ai/embeddingModels';

/**
 * Keeps document_chunks in sync with structured knowledge (skills,
 * experience, projects, education, achievements) whenever the admin
 * creates/updates/deletes a record. This is what lets the RAG pipeline
 * retrieve structured data the same way it retrieves uploaded documents.
 */
export async function indexKnowledgeItem(params: {
  sourceType:
    | 'project'
    | 'skill'
    | 'experience'
    | 'education'
    | 'achievement'
    | 'profile'
    | 'certification'
    | 'service'
    | 'personal'
    | 'career';
  sourceId: string;
  name: string;
  text: string;
  visibility: 'public' | 'private';
  category?: string | null;
}) {
  const { sourceType, sourceId, name, text, visibility, category } = params;

  const cleaned = text.trim();
  if (!cleaned) return deindexKnowledgeItem(sourceType, sourceId);

  // Embedding is the slow part, so skip items that have not changed. This
  // is what keeps the seed step of a deploy short.
  const hash = createHash('sha256')
    .update(JSON.stringify([env.embeddingModel, name, cleaned, visibility, category ?? null]))
    .digest('hex');
  const { rows: unchanged } = await pool.query(
    `SELECT 1 FROM document_chunks WHERE source_type = $1 AND source_id = $2 AND metadata->>'hash' = $3 LIMIT 1`,
    [sourceType, sourceId, hash]
  );
  if (unchanged.length) return;

  // Embed first, then swap old chunks for new ones in one transaction: a
  // failed embedding must not leave the item without any chunks.
  const chunks = chunkText(cleaned, 800, 100);
  const embeddings = await getEmbeddings(chunks);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM document_chunks WHERE source_type = $1 AND source_id = $2', [sourceType, sourceId]);
    for (let i = 0; i < chunks.length; i++) {
      await client.query(
        `INSERT INTO document_chunks (content, embedding, source_type, source_id, category, visibility, metadata)
         VALUES ($1, $2::vector, $3, $4, $5, $6, $7)`,
        [
          chunks[i],
          toVectorLiteral(embeddings[i]),
          sourceType,
          sourceId,
          category ?? null,
          visibility,
          JSON.stringify({ name, chunkIndex: i, hash, model: env.embeddingModel }),
        ]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function deindexKnowledgeItem(sourceType: string, sourceId: string) {
  await pool.query('DELETE FROM document_chunks WHERE source_type = $1 AND source_id = $2', [
    sourceType,
    sourceId,
  ]);
}

/**
 * Embeds again whatever was embedded by another model, uploaded documents
 * included. Vectors of two models cannot be compared, so leftovers would
 * turn up in the wrong answers. Does nothing while the model stays the same.
 */
export async function reembedOldChunks(): Promise<number> {
  const { rows } = await pool.query(
    `SELECT id, content FROM document_chunks WHERE COALESCE(metadata->>'model', $1) <> $2`,
    [FIRST_MODEL, env.embeddingModel]
  );
  for (const row of rows) {
    const embedding = await getEmbedding(row.content);
    await pool.query(
      `UPDATE document_chunks SET embedding = $2::vector, metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb WHERE id = $1`,
      [row.id, toVectorLiteral(embedding), JSON.stringify({ model: env.embeddingModel })]
    );
  }
  return rows.length;
}
