import { memo, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, RefreshCcw } from 'lucide-react';
import type { ChatMessage } from '@/types';

const COMPONENTS: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="table-scroll">
      <table>{children}</table>
    </div>
  ),
};

const actionClass = 'flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted hover:bg-ink/[0.06] hover:text-ink';

export const MessageBubble = memo(function MessageBubble({
  message,
  onRegenerate,
}: {
  message: ChatMessage;
  onRegenerate?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-[22px] rounded-br-md bg-bubble px-4 py-2.5 [overflow-wrap:anywhere]">{message.content}</p>
      </div>
    );
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked by the browser: the text can still be selected.
    }
  }

  return (
    <div>
      {message.content ? (
        <div className="markdown-body">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
            {message.content}
          </ReactMarkdown>
        </div>
      ) : (
        <div role="status" aria-label="Writing an answer" className="flex h-7 items-center gap-1.5">
          <span className="typing-dot" />
          <span className="typing-dot" />
          <span className="typing-dot" />
        </div>
      )}

      {!message.isStreaming && message.content && (
        <div className="-ml-2 mt-2 flex">
          <button onClick={copy} className={actionClass}>
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy'}
          </button>
          {onRegenerate && (
            <button onClick={onRegenerate} className={actionClass}>
              <RefreshCcw size={15} /> Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
});
