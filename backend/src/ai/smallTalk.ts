/**
 * Friendly replies to messages that are only a greeting, thanks, praise or
 * goodbye. The model is told to answer questions about one developer, so it
 * treats "good" as an unclear question. "ok" and "yes" are left to the
 * model: they can be the answer to something it just offered.
 */
const KINDS: { words: string; reply: (name: string) => string }[] = [
  {
    words: 'hi|hii+|hello+|hey+|hy|yo|namaste|namaskar|good (morning|afternoon|evening)|नमस्ते',
    reply: (name) => `Hi! Ask me anything about ${name}: his work, projects, skills or how to contact him.`,
  },
  {
    words: 'thanks?|thank ?(you|u)|thanx|thnx|thx|ty|tysm|shukriya|dhanyawad|dhanyavaad|धन्यवाद|शुक्रिया',
    reply: (name) => `You're welcome! Ask me if you want to know anything else about ${name}.`,
  },
  {
    words: 'good|great|nice|cool|awesome|wow|amazing|perfect|excellent|superb?|gud|gr8|badhiya|bahut badhiya|mast|sahi|accha|acha|achha|अच्छा',
    reply: (name) => `Glad that helped! What else would you like to know about ${name}?`,
  },
  {
    words: 'bye+|goodbye|good ?bye|see (you|u|ya)|good night|gn|alvida',
    reply: (name) => `Bye! Come back any time you want to know more about ${name}.`,
  },
];
const FILLER = '(very|so|really|too|much|a lot|bro|bhai|sir|yaar|dear|there|one|work|job|hai|ji|very much)';
const PATTERNS = KINDS.map(({ words, reply }) => ({
  test: new RegExp(`^(${FILLER} )*(${words})( (${words}|${FILLER}))*$`),
  reply,
}));

export function smallTalkReply(message: string, name: string): string | null {
  const text = message
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return PATTERNS.find((p) => p.test.test(text))?.reply(name) ?? null;
}
