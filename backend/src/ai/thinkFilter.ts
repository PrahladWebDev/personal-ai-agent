/**
 * Removes <think>...</think> blocks from a token stream. Some reasoning
 * models put their private notes in the normal answer text; visitors must
 * never see those. Tags can be split across tokens, so a possible partial
 * tag is held back until the next token decides it.
 */
export function createThinkFilter(onText: (text: string) => void) {
  const OPEN = '<think>';
  const CLOSE = '</think>';
  let buffer = '';
  let thinking = false;
  let started = false;

  const emit = (text: string) => {
    const out = started ? text : text.replace(/^\s+/, '');
    if (!out) return;
    started = true;
    onText(out);
  };

  /** Length of the longest end of `text` that could be the start of `tag`. */
  const partialTag = (text: string, tag: string) => {
    for (let n = Math.min(tag.length - 1, text.length); n > 0; n--) {
      if (tag.startsWith(text.slice(-n))) return n;
    }
    return 0;
  };

  return {
    push(token: string) {
      buffer += token;
      for (;;) {
        const tag = thinking ? CLOSE : OPEN;
        const at = buffer.indexOf(tag);
        if (at === -1) break;
        if (!thinking) emit(buffer.slice(0, at));
        buffer = buffer.slice(at + tag.length);
        thinking = !thinking;
      }
      const keep = partialTag(buffer, thinking ? CLOSE : OPEN);
      if (!thinking) emit(buffer.slice(0, buffer.length - keep));
      buffer = buffer.slice(buffer.length - keep);
    },
    end() {
      if (!thinking) emit(buffer);
      buffer = '';
    },
  };
}
