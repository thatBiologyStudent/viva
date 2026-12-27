import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { LoaderCircle, SendHorizontal } from 'lucide-react';
import type { Attempt, QuestionRow } from '../../db';
import { href } from '../../route';
import { askAbout, currentTutor, sourcesFor } from '../../services/grading/ask';
import type { AiGrader } from '../../services/grading/grade';
import { Button, IconButton } from '../ui';
import { Markdown } from '../ui/Markdown';
import { optionOrder } from './QuestionView';

/** Ask the AI about the correction, with the lecture's source text behind it. Nothing is sent before that. */
export function AskWhy({ row, attempt, seed }: { row: QuestionRow; attempt: Attempt; seed: string }) {
  const [tutor, setTutor] = useState<AiGrader | null>();
  const [text, setText] = useState('');
  const [waiting, setWaiting] = useState('');
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const sources = useLiveQuery(() => sourcesFor(row), [row.deckId, row.subjectId]);
  useEffect(() => {
    let live = true;
    void currentTutor().then((t) => live && setTutor(t));
    return () => void (live = false);
  }, []);
  const turns = attempt.chat ?? [];
  useEffect(() => {
    if (waiting) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [waiting]);

  const send = async (question: string) => {
    if (!question || waiting || !tutor) return;
    setWaiting(question);
    setError('');
    setText('');
    try {
      await askAbout(row, attempt.id, question, tutor, row.data.type === 'multiple_choice' ? optionOrder(row.data, seed) : undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setText((now) => now || question);
    } finally {
      setWaiting('');
    }
  };

  if (tutor === undefined || !sources) return null;
  const names = sources.files.map((f) => f.name).join(', ');
  return (
    <section className="card space-y-3 p-4">
      <div>
        <h3>Ask why</h3>
        <p className="text-sm text-muted">
          {!tutor ? <>To ask about this correction, <a className="text-pen underline" href={href(['settings'])}>set up an AI in Settings</a>.</> : sources.borrowed ? 'This has no source text of its own, so the AI looks in the other lectures of the subject.' : names ? `The AI looks it up in ${names}.` : 'Without a source text the AI answers from general knowledge. You can add one on the lecture page.'}
        </p>
      </div>
      {(turns.length > 0 || waiting) && (
        <div className="space-y-3" aria-live="polite">
          {[...turns, ...(waiting ? [{ by: 'me' as const, text: waiting }] : [])].map((t, i) =>
            t.by === 'me' ? <p key={i} className="ml-8 rounded-lg bg-pen-soft px-4 py-2.5 break-words whitespace-pre-wrap">{t.text}</p> : <Markdown key={i} text={t.text} className="break-words" />
          )}
          {waiting && <p className="flex items-center gap-2 text-muted" role="status"><LoaderCircle className="spin" size={20} aria-hidden /> Looking it up…</p>}
        </div>
      )}
      {error && <p role="alert" className="rounded-lg bg-wrong-soft p-3 text-wrong">{error}</p>}
      {tutor && (
        <>
          {!turns.length && !waiting && attempt.score !== 1 && <Button onClick={() => void send('Why is my answer wrong?')}>Why is my answer wrong?</Button>}
          <div className="flex items-end gap-2">
            <textarea
              className="field min-h-11 flex-1"
              rows={text.includes('\n') || text.length > 70 ? 3 : 1}
              aria-label="Your question"
              placeholder={turns.length ? 'Ask further' : 'Your question'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                // Otherwise Ctrl/Cmd + Enter would move on to the next question.
                e.stopPropagation();
                e.preventDefault();
                void send(text.trim());
              }}
            />
            <IconButton label="Ask" disabled={!text.trim() || Boolean(waiting)} onClick={() => void send(text.trim())}><SendHorizontal size={20} /></IconButton>
          </div>
        </>
      )}
      <div ref={end} />
    </section>
  );
}
