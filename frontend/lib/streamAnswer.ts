import { API_BASE } from './api';

/** Sends a question and passes on the answer piece by piece as it is written. */
export async function streamAnswer(options: {
  question: string;
  conversationId: string;
  signal: AbortSignal;
  onText: (text: string) => void;
}): Promise<void> {
  const res = await fetch(`${API_BASE}/ai/chat`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: options.question, conversationId: options.conversationId }),
    signal: options.signal,
  });
  if (res.status === 429) throw new Error('Too many questions in a short time. Wait a minute, then try again.');
  if (!res.ok || !res.body) throw new Error('The agent could not be reached. Check your connection and try again.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';
    for (const event of events) {
      const lines = event.split('\n');
      const data = lines.find((line) => line.startsWith('data:'));
      if (lines.includes('event: token') && data) options.onText(JSON.parse(data.slice(5)));
    }
  }
}
