import type { ChatMessage, Conversation } from '@/types';

/**
 * Past chats, kept in the visitor's own browser. The server stores each
 * conversation too (the model needs it for follow-up questions) but has no
 * endpoint to read one back, so the visible history lives here.
 */
const KEY = 'personalAiAgent.chats';
const OLD_KEY = 'personalAiAgent.chat'; // one single chat, before the sidebar existed
const MAX_CHATS = 30;

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : // The server stores ids as UUIDs, so the fallback has to be one too.
      'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

export function titleFor(question: string): string {
  const text = question.replace(/\s+/g, ' ').trim();
  return text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
}

/** An answer cut off by closing the page can never finish: keep its text, drop it when empty. */
const settle = (messages: ChatMessage[]) =>
  messages.map((m) => ({ ...m, isStreaming: false })).filter((m) => m.role === 'user' || m.content);

export function loadConversations(): Conversation[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(saved)) {
      return saved
        .filter((c) => c?.id && Array.isArray(c.messages) && c.messages.length)
        .map((c) => ({ ...c, messages: settle(c.messages) }));
    }
    const old = JSON.parse(window.localStorage.getItem(OLD_KEY) ?? 'null');
    if (old?.conversationId && Array.isArray(old.messages) && old.messages.length) {
      const messages = settle(old.messages);
      return [{ id: old.conversationId, title: titleFor(messages[0]?.content ?? 'Chat'), updatedAt: Date.now(), messages }];
    }
  } catch {
    // Unreadable or blocked storage: start with no history.
  }
  return [];
}

export function saveConversations(conversations: Conversation[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(conversations.slice(0, MAX_CHATS)));
    window.localStorage.removeItem(OLD_KEY);
  } catch {
    // Storage can fail (full, private browsing). The open chat still works.
  }
}
