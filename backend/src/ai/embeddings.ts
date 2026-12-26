import { env } from '../config/env';

/**
 * Local embedding generation using transformers.js (@xenova/transformers).
 * Runs entirely on the VPS CPU - no external embedding API, no cost, and
 * no personal data leaves the server just to build vectors. Model is
 * small enough (~120MB, 384-dim output) to run comfortably on a 4GB VPS.
 *
 * The pipeline is loaded once and cached (singleton) since loading it is
 * the expensive part.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let embedderPromise: Promise<any> | null = null;

/** The model behind every chunk saved before chunks recorded theirs. */
export const FIRST_MODEL = 'Xenova/all-MiniLM-L6-v2';

async function getEmbedder() {
  if (!embedderPromise) {
    embedderPromise = (async () => {
      const { pipeline } = await import('@xenova/transformers');
      return pipeline('feature-extraction', env.embeddingModel);
    })().catch((err) => {
      // Don't cache a failed model download, or every later call fails too.
      embedderPromise = null;
      throw err;
    });
  }
  return embedderPromise;
}

/** E5 models are trained with a label that says which side of the search a text is on. */
export function labelled(model: string, text: string, side: 'query' | 'passage'): string {
  return /(^|[/-])e5-/i.test(model) ? `${side}: ${text}` : text;
}

/**
 * How similar a chunk must be to be passed on (`keep`) and to be shown as a
 * source (`cite`). E5 scores everything between about 0.75 and 0.87, so its
 * limits sit much higher than those of the MiniLM models.
 */
export function similarityLimits(model: string = env.embeddingModel): { keep: number; cite: number } {
  return /(^|[/-])e5-/i.test(model) ? { keep: 0.78, cite: 0.825 } : { keep: 0.2, cite: 0.35 };
}

export async function getEmbedding(text: string, side: 'query' | 'passage' = 'passage'): Promise<number[]> {
  const embedder = await getEmbedder();
  const output = await embedder(labelled(env.embeddingModel, text, side), { pooling: 'mean', normalize: true });
  return Array.from(output.data as Float32Array);
}

export async function getEmbeddings(texts: string[]): Promise<number[][]> {
  const results: number[][] = [];
  for (const text of texts) {
    // Sequential on purpose: keeps memory flat and predictable on a
    // resource-constrained (4GB) VPS rather than loading many texts
    // through the model in parallel.
    results.push(await getEmbedding(text));
  }
  return results;
}

export function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(',')}]`;
}
