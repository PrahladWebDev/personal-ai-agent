import { labelled, similarityLimits } from '../src/ai/embeddingModels';

describe('embedding models', () => {
  it('labels texts for E5 models only', () => {
    expect(labelled('Xenova/multilingual-e5-small', 'hi', 'query')).toBe('query: hi');
    expect(labelled('Xenova/multilingual-e5-small', 'hi', 'passage')).toBe('passage: hi');
    expect(labelled('Xenova/all-MiniLM-L6-v2', 'hi', 'query')).toBe('hi');
  });
  it('uses limits that suit the scores of each model', () => {
    expect(similarityLimits('Xenova/multilingual-e5-small').cite).toBeGreaterThan(0.8);
    expect(similarityLimits('Xenova/all-MiniLM-L6-v2')).toEqual({ keep: 0.2, cite: 0.35 });
  });
});
