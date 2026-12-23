import { smallTalkReply } from '../src/ai/smallTalk';
const reply = (m: string) => smallTalkReply(m, 'Prahlad');
it.each(['good', 'Very good!', 'thanks bro', 'thank you so much', 'hi', 'hello there', 'nice work', 'namaste ji', 'bahut badhiya', 'good morning', 'bye', 'धन्यवाद'])(
  'replies to %s', (m) => expect(reply(m)).toContain('Prahlad'));
it.each(['good projects', 'is he good', 'ok', 'yes', 'hi what is his job', 'cool apps he made', 'nice, link?', 'work', 'job', 'bhai'])(
  'leaves %s to the model', (m) => expect(reply(m)).toBeNull());
it('treats good morning and good night as greetings, not praise', () => {
  expect(reply('good morning')).toMatch(/^Hi/);
  expect(reply('good night')).toMatch(/^Bye/);
});
