'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, Moon, PanelLeft, SquarePen, Sun } from 'lucide-react';
import type { ChatMessage, Conversation, ProfileLink } from '@/types';
import { loadConversations, newId, saveConversations, titleFor } from '@/lib/conversations';
import { streamAnswer } from '@/lib/streamAnswer';
import { ChatSidebar } from './ChatSidebar';
import { Composer } from './Composer';
import { MessageBubble } from './MessageBubble';
import { SuggestedQuestions } from './SuggestedQuestions';

const iconButton = 'flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-ink/[0.07] hover:text-ink';

export function ChatWindow({ agentName, links }: { agentName: string; links: ProfileLink[] }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  // A new chat has an id but joins the list only with its first question.
  const [activeId, setActiveId] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const active = conversations.find((c) => c.id === activeId);
  const messages = active?.messages ?? [];
  const firstName = agentName.split(' ')[0] || 'this developer';

  useEffect(() => {
    const saved = loadConversations();
    setConversations(saved);
    setActiveId(saved[0]?.id ?? newId());
    setSidebarOpen(window.innerWidth >= 1024);
    setDark(document.documentElement.dataset.chatTheme === 'dark');
    setHydrated(true);
    return () => abortRef.current?.abort();
  }, []);

  // Not on every streamed word: the finished answer is saved in one go.
  useEffect(() => {
    if (hydrated && !answeringId) saveConversations(conversations);
  }, [conversations, hydrated, answeringId]);

  // Follow the answer while it is written, unless the visitor scrolled up to read.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [messages, atBottom]);

  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const closeOnPhone = () => window.innerWidth < 768 && setSidebarOpen(false);

  function openConversation(id: string) {
    setActiveId(id);
    setAtBottom(true);
    closeOnPhone();
  }

  function deleteConversation(id: string) {
    if (answeringId === id) abortRef.current?.abort();
    setConversations((all) => all.filter((c) => c.id !== id));
    if (id === activeId) setActiveId(newId());
  }

  function toggleTheme() {
    const theme = dark ? 'light' : 'dark';
    document.documentElement.dataset.chatTheme = theme;
    setDark(!dark);
    try {
      window.localStorage.setItem('personalAiAgent.theme', theme);
    } catch {
      // The choice just won't be remembered.
    }
  }

  /** Asks a question. `kept` is the chat above it, which differs when trying again. */
  async function ask(question: string, kept: ChatMessage[]) {
    if (answeringId) return;
    const id = activeId;
    const answerId = newId();
    const text = question.trim();

    setFailure(null);
    setAtBottom(true);
    setAnsweringId(id);
    setConversations((all) => {
      const existing = all.find((c) => c.id === id);
      const updated: Conversation = {
        id,
        title: existing?.title ?? titleFor(text),
        updatedAt: Date.now(),
        messages: [
          ...kept,
          { id: newId(), role: 'user', content: text },
          { id: answerId, role: 'assistant', content: '', isStreaming: true },
        ],
      };
      return [updated, ...all.filter((c) => c.id !== id)];
    });

    const updateAnswer = (change: (m: ChatMessage) => ChatMessage) =>
      setConversations((all) =>
        all.map((c) => (c.id === id ? { ...c, messages: c.messages.map((m) => (m.id === answerId ? change(m) : m)) } : c))
      );

    const controller = new AbortController();
    abortRef.current = controller;
    let received = false;
    try {
      await streamAnswer({
        question: text,
        conversationId: id,
        signal: controller.signal,
        onText: (part) => {
          received = true;
          updateAnswer((m) => ({ ...m, content: m.content + part }));
        },
      });
      if (!received) setFailure({ id, text: 'No answer came back. Try again.' });
    } catch (err) {
      if (!controller.signal.aborted) {
        const network = err instanceof TypeError; // the browser's own wording is cryptic
        setFailure({
          id,
          text: network ? 'The connection was lost. Check your internet and try again.' : (err as Error).message,
        });
      } else if (!received) {
        updateAnswer((m) => ({ ...m, content: '_Stopped._' }));
      }
    } finally {
      updateAnswer((m) => ({ ...m, isStreaming: false }));
      setConversations((all) =>
        all.map((c) => (c.id === id ? { ...c, messages: c.messages.filter((m) => m.id !== answerId || m.content) } : c))
      );
      setAnsweringId(null);
    }
  }

  function askAgain() {
    const index = messages.map((m) => m.role).lastIndexOf('user');
    if (index >= 0) ask(messages[index].content, messages.slice(0, index));
  }

  const composer = (
    <Composer
      placeholder={`Ask about ${firstName}`}
      isAnswering={answeringId !== null}
      focusKey={activeId}
      onSend={(text) => ask(text, messages)}
      onStop={() => abortRef.current?.abort()}
    />
  );
  const showFailure = failure?.id === activeId;
  const isEmpty = messages.length === 0;

  return (
    <div className="fixed inset-0 flex bg-paper font-chat text-base text-ink [&_:is(a,button):focus-visible]:outline-accent">
      <ChatSidebar
        open={sidebarOpen}
        conversations={conversations}
        activeId={activeId}
        links={links}
        onSelect={openConversation}
        onNew={() => openConversation(newId())}
        onDelete={deleteConversation}
        onClose={closeSidebar}
      />

      <main className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1 px-3">
          {!sidebarOpen && (
            <>
              <button onClick={() => setSidebarOpen(true)} aria-label="Open sidebar" className={iconButton}>
                <PanelLeft size={19} />
              </button>
              <button onClick={() => openConversation(newId())} aria-label="New chat" className={iconButton}>
                <SquarePen size={18} />
              </button>
            </>
          )}
          {!isEmpty && (
            <span className="flex min-w-0 items-center gap-2.5 px-2 font-semibold">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/avatar.jpg" alt="" width={28} height={28} className="h-7 w-7 rounded-full" />
              <span className="truncate">{agentName || 'Personal AI agent'}</span>
            </span>
          )}
          <button onClick={toggleTheme} aria-label={dark ? 'Use light theme' : 'Use dark theme'} className={`${iconButton} ml-auto`}>
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </header>

        {!hydrated ? null : isEmpty ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
            <div className="m-auto w-full max-w-[720px] pb-[12vh] pt-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/avatar.jpg" alt={agentName} width={88} height={88} className="mx-auto h-[88px] w-[88px] rounded-full" />
              <h1 className="mt-5 text-balance text-center text-[28px] font-bold leading-tight tracking-[-0.01em] sm:text-[34px]">
                What do you want to know about {firstName}?
              </h1>
              <p className="mx-auto mb-7 mt-2.5 max-w-[56ch] text-balance text-center text-muted">
                I&apos;m his AI agent. Ask in English, Hindi or Hinglish. Typos are fine.
              </p>
              {composer}
              <div className="mt-5">
                <SuggestedQuestions onPick={(q) => ask(q, [])} />
              </div>
            </div>
          </div>
        ) : (
          <>
            <div
              ref={scrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 60);
              }}
              className="min-h-0 flex-1 overflow-y-auto px-4 [scrollbar-gutter:stable_both-edges]"
            >
              <div className="mx-auto max-w-[720px] space-y-7 pb-10 pt-4">
                {messages.map((m, i) => (
                  <MessageBubble key={m.id} message={m} onRegenerate={i === messages.length - 1 && !answeringId ? askAgain : undefined} />
                ))}
                {showFailure && (
                  <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line px-4 py-3">
                    <span className="min-w-0 flex-1 basis-56">{failure.text}</span>
                    <button onClick={askAgain} className="rounded-full bg-accent px-4 py-1.5 font-semibold text-on-accent">
                      Try again
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="relative shrink-0 px-4 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
              {!atBottom && (
                <button
                  onClick={() => setAtBottom(true)}
                  aria-label="Jump to the latest message"
                  className="absolute -top-12 left-1/2 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-line bg-raised"
                >
                  <ArrowDown size={17} />
                </button>
              )}
              <div className="mx-auto max-w-[720px]">
                {composer}
                <p className="pt-2 text-center text-xs text-muted">AI can make mistakes. Check important details with {firstName}.</p>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
