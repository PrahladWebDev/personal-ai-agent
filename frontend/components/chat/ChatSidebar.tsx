import { useEffect } from 'react';
import { PanelLeftClose, SquarePen, Trash2 } from 'lucide-react';
import type { Conversation, ProfileLink } from '@/types';

export function ChatSidebar({
  open,
  conversations,
  activeId,
  links,
  onSelect,
  onNew,
  onDelete,
  onClose,
}: {
  open: boolean;
  conversations: Conversation[];
  activeId: string;
  links: ProfileLink[];
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // On a phone the sidebar covers the chat, so Escape closes it.
      if (e.key === 'Escape' && window.innerWidth < 768) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={onClose} aria-hidden="true" />
      <aside
        aria-label="Chats"
        className="fixed inset-y-0 left-0 z-30 flex w-[280px] max-w-[85vw] shrink-0 flex-col bg-side md:static md:z-auto md:w-[268px]"
      >
        <div className="flex h-14 items-center justify-between px-3">
          <button onClick={onNew} className="flex h-10 items-center gap-2.5 rounded-lg px-2.5 font-semibold hover:bg-ink/[0.07]">
            <SquarePen size={18} className="text-accent" /> New chat
          </button>
          <button onClick={onClose} aria-label="Close sidebar" className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-ink/[0.07] hover:text-ink">
            <PanelLeftClose size={19} />
          </button>
        </div>

        <nav aria-label="Past chats" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {conversations.length === 0 ? (
            <p className="px-2.5 text-sm leading-relaxed text-muted">Your chats will be listed here. They are saved in this browser only.</p>
          ) : (
            <ul className="space-y-0.5">
              {conversations.map((c) => (
                <li key={c.id} className={`group flex items-center rounded-lg ${c.id === activeId ? 'bg-ink/10' : 'hover:bg-ink/[0.06]'}`}>
                  <button
                    onClick={() => onSelect(c.id)}
                    aria-current={c.id === activeId ? 'page' : undefined}
                    className="min-w-0 flex-1 truncate rounded-lg px-2.5 py-2 text-left text-[15px]"
                  >
                    {c.title}
                  </button>
                  <button
                    onClick={() => onDelete(c.id)}
                    aria-label={`Delete chat: ${c.title}`}
                    className="mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:text-ink focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>

        {links.length > 0 && (
          <div className="flex flex-wrap justify-between gap-x-2 border-t border-line px-5 py-3.5 text-sm">
            {links.map((link) => (
              <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer" className="py-1 text-muted hover:text-ink hover:underline">
                {link.label}
              </a>
            ))}
          </div>
        )}
      </aside>
    </>
  );
}
