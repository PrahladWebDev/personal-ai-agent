const QUESTIONS = [
  'What is his latest project?',
  'Where does he work now?',
  'What are his strongest skills?',
  'Which mobile apps has he built?',
  'How can I contact him?',
];

export function SuggestedQuestions({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {QUESTIONS.map((q) => (
        <button key={q} onClick={() => onPick(q)} className="rounded-full border border-line px-4 py-2 text-[15px] text-muted hover:border-accent hover:text-ink">
          {q}
        </button>
      ))}
    </div>
  );
}
