import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square } from 'lucide-react';

const MAX_LENGTH = 500; // same limit as the server (MAX_QUESTION_LENGTH)

export function Composer({
  placeholder,
  isAnswering,
  focusKey,
  onSend,
  onStop,
}: {
  placeholder: string;
  isAnswering: boolean;
  /** The box takes focus again whenever this changes, e.g. on a new chat. */
  focusKey: string;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState('');
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // Grow with the text up to about six lines, then scroll.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 168)}px`;
  }, [text]);

  useEffect(() => {
    // Not on touch screens, where focus opens the keyboard over the page.
    if (window.matchMedia('(hover: hover)').matches) boxRef.current?.focus();
  }, [focusKey]);

  function send() {
    if (!text.trim() || isAnswering) return;
    onSend(text);
    setText('');
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="rounded-[26px] border border-line bg-raised shadow-[0_2px_10px_rgb(24_35_45/0.06)] focus-within:border-accent"
    >
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <div className="flex items-end gap-2 p-2 pl-5">
        <textarea
          id="question"
          ref={boxRef}
          rows={1}
          value={text}
          maxLength={MAX_LENGTH}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // isComposing: Enter is picking a word in a Hindi or other IME keyboard.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          className="min-w-0 flex-1 resize-none bg-transparent py-2 text-base leading-6 outline-none placeholder:text-muted"
        />
        {text.length > MAX_LENGTH - 100 && (
          <span className="pb-2.5 text-xs tabular-nums text-muted">{MAX_LENGTH - text.length} left</span>
        )}
        {isAnswering ? (
          <button type="button" onClick={onStop} aria-label="Stop answering" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-paper">
            <Square size={14} fill="currentColor" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!text.trim()}
            aria-label="Send question"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent disabled:bg-line disabled:text-muted"
          >
            <ArrowUp size={20} strokeWidth={2.4} />
          </button>
        )}
      </div>
    </form>
  );
}
