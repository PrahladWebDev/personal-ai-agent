import { ageOn } from '../src/rag/contextBuilder';
import { scriptHint } from '../src/rag/promptBuilder';
import { normalizeQuestion } from '../src/ai/queryNormalizer';

it('changes age on the birthday itself', () => {
  expect(ageOn('2002-12-08', '2026-12-07')).toBe(23);
  expect(ageOn('2002-12-08', '2026-12-08')).toBe(24);
  expect(ageOn('2002-12-08', '2027-01-01')).toBe(24);
});
it('matches the letters the visitor used', () => {
  expect(scriptHint('tabkit kya hai')).toMatch(/Never use Devanagari/);
  expect(scriptHint('टैबकिट क्या है')).toMatch(/in Devanagari/);
});
it.each([['gnder', 'gender'], ['dob', 'date of birth'], ['uski umar', 'his age'], ['age', 'age']])('%s -> %s', (q, out) =>
  expect(normalizeQuestion(q)).toBe(out)
);
