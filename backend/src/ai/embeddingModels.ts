// What differs between embedding models. Free of config, so the benchmark runs without a .env.

/** The model behind every chunk saved before chunks recorded theirs. */
export const FIRST_MODEL = 'Xenova/all-MiniLM-L6-v2';

/** E5 models are trained with a label that says which side of the search a text is on. */
export function labelled(model: string, text: string, side: 'query' | 'passage'): string {
  return /(^|[/-])e5-/i.test(model) ? `${side}: ${text}` : text;
}

/**
 * How similar a chunk must be to be passed on (`keep`) and to be shown as a
 * source (`cite`). E5 scores everything between about 0.75 and 0.87, so its
 * limits sit much higher than those of the MiniLM models.
 */
export function similarityLimits(model: string): { keep: number; cite: number } {
  return /(^|[/-])e5-/i.test(model) ? { keep: 0.78, cite: 0.825 } : { keep: 0.2, cite: 0.35 };
}
