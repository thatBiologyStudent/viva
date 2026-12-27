import { useEffect, useMemo, useState } from 'react';
import { CircleCheck, CircleDot, CircleX, LoaderCircle } from 'lucide-react';
import { db, type Attempt, type Grade, type Mark, type QuestionRow } from '../../db';
import { isWritten } from '../../format/types';
import { currentGrader, gradeWithAi, type AiGrader } from '../../services/grading/grade';
import { checkAnswer, scoreMarks } from '../../services/scoring/score';
import { Button, percent, Segmented } from '../ui';
import { Markdown } from '../ui/Markdown';
import { AskWhy } from './AskWhy';
import { QuestionView } from './QuestionView';

/** An answered question with its correction. Typo decisions and marks can be changed here. */
export function Review({ row, attempt, seed, autoGrade }: { row: QuestionRow; attempt: Attempt; seed: string; autoGrade?: boolean }) {
  const q = row.data;
  const written = isWritten(q);
  const checked = useMemo(() => (written ? undefined : checkAnswer(q, attempt.answer, attempt.grade?.settled, attempt.answer.aspect)), [q, written, attempt]);
  const near = checked?.parts.filter((p) => p.verdict === 'near') ?? [];

  const settle = (id: string, right: boolean) => {
    const settled = { ...attempt.grade?.settled, [id]: right };
    void db.attempts.update(attempt.id, { score: checkAnswer(q, attempt.answer, settled, attempt.answer.aspect).score, grade: { ...attempt.grade, by: 'app', settled } });
  };

  return (
    <div className="space-y-5">
      <QuestionView row={row} answer={attempt.answer} onChange={() => undefined} locked checked={checked} seed={seed} />
      {near.map((p) => {
        const s = attempt.grade?.settled?.[p.id];
        return (
          <div key={p.id} className="rounded-lg bg-near-soft p-4">
            <p className="mb-3">
              You wrote <strong>{p.given}</strong>. The answer is <strong>{p.expected}</strong>. Only a typo, or did you mean something else?
            </p>
            <div className="flex flex-wrap gap-2">
              <Button aria-pressed={s === true} kind={s === true ? 'primary' : 'plain'} onClick={() => settle(p.id, true)}>Typo, count it</Button>
              <Button aria-pressed={s === false} kind={s === false ? 'primary' : 'plain'} onClick={() => settle(p.id, false)}>It was wrong</Button>
            </div>
          </div>
        );
      })}
      {attempt.score !== null && <Score score={attempt.score} />}
      {written && <WrittenReview row={row} attempt={attempt} autoGrade={autoGrade} />}
      {q.explanation && (
        <section className="rounded-lg border border-line bg-paper p-4">
          <h3 className="mb-1">Explanation</h3>
          <Markdown text={q.explanation} />
        </section>
      )}
      {q.source && (
        <p className="text-sm text-muted">
          {q.source.kind === 'past_exam' ? 'From a past exam' : 'Written from the lecture material'}
          {q.source.ref && `: ${q.source.ref}`}
        </p>
      )}
      <AskWhy row={row} attempt={attempt} seed={seed} />
    </div>
  );
}

function Score({ score }: { score: number }) {
  const [tone, Icon, word] = score >= 0.95 ? (['text-good', CircleCheck, 'Right'] as const) : score >= 0.5 ? (['text-near', CircleDot, 'Partly right'] as const) : (['text-wrong', CircleX, 'Not yet'] as const);
  return (
    <p className={`flex items-center gap-2 text-lg font-bold ${tone}`} aria-live="polite">
      <Icon size={24} aria-hidden /> {word}, {percent(score)}
    </p>
  );
}

const MARK_OPTIONS: { value: Mark; label: string }[] = [
  { value: 'hit', label: 'Yes' },
  { value: 'partial', label: 'Partly' },
  { value: 'miss', label: 'No' },
];
const GRADER_NAMES: Record<Grade['by'], string> = { vibe: 'Vibe', api: 'your AI provider', self: 'you', app: 'the app' };

function WrittenReview({ row, attempt, autoGrade }: { row: QuestionRow; attempt: Attempt; autoGrade?: boolean }) {
  const q = row.data;
  const points = isWritten(q) ? q.key_points : [];
  const [grader, setGrader] = useState<AiGrader | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [marks, setMarks] = useState<(Mark | undefined)[]>([]);

  const grade = async (by: AiGrader) => {
    setBusy(true);
    setError('');
    try {
      const deck = await db.decks.get(row.deckId);
      const r = await gradeWithAi(row, attempt.answer.text ?? '', by, deck?.language);
      // Marked by hand in the meantime? Then that stands.
      if ((await db.attempts.get(attempt.id))?.score === null) await db.attempts.update(attempt.id, r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let live = true;
    void currentGrader().then((g) => {
      if (!live) return;
      setGrader(g);
      if (g && autoGrade && attempt.score === null) void grade(g);
    });
    return () => void (live = false);
    // Once per answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt.id]);

  const shown = attempt.grade?.marks ?? marks;
  const mark = (i: number, m: Mark) => {
    const next = points.map((_, k) => (k === i ? m : shown[k]));
    setMarks(next);
    if (next.every(Boolean))
      void db.attempts.update(attempt.id, {
        score: scoreMarks(points, next as Mark[]),
        grade: { ...(attempt.grade ?? { by: 'self' }), marks: next as Mark[], overridden: Boolean(attempt.grade && attempt.grade.by !== 'self') },
      });
  };

  // Nothing written: nothing to mark, only something to learn.
  if (!attempt.answer.text?.trim())
    return (
      <section className="card space-y-4 p-4">
        <div>
          <h3 className="mb-1">A full answer includes</h3>
          <ul className="list-disc space-y-1 pl-5">{points.map((k, i) => <li key={i}><Markdown inline text={k.text} /></li>)}</ul>
        </div>
        {isWritten(q) && q.model_answer && <div><h3 className="mb-1">Model answer</h3><Markdown text={q.model_answer} /></div>}
      </section>
    );

  return (
    <div className="space-y-5">
      {busy && <p className="flex items-center gap-2 text-muted" role="status"><LoaderCircle className="spin" size={20} aria-hidden /> Your answer is being graded. You can also mark it yourself below.</p>}
      {error && <p role="alert" className="rounded-lg bg-wrong-soft p-3 text-wrong">{error} Mark the key points yourself, or try again.</p>}
      {attempt.grade?.feedback && (
        <section className="rounded-lg bg-pen-soft p-4">
          <h3 className="mb-1">Feedback</h3>
          <p>{attempt.grade.feedback}</p>
        </section>
      )}
      <section className="card p-4">
        <h3>Did your answer include this?</h3>
        <p className="mb-3 text-sm text-muted">
          {attempt.grade ? `Marked by ${GRADER_NAMES[attempt.grade.by]}${attempt.grade.overridden ? ', changed by you' : ''}. Change a mark if you disagree.` : 'Mark every point to get a score.'}
        </p>
        <ul className="divide-y divide-line">
          {points.map((k, i) => (
            <li key={i} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
              <Markdown inline text={k.text} className="flex-1" />
              <div className="sm:w-56"><Segmented label={k.text} value={shown[i] ?? ('' as Mark)} options={MARK_OPTIONS} onChange={(m) => mark(i, m)} /></div>
            </li>
          ))}
        </ul>
        {attempt.score === null && grader && !busy && <Button className="mt-3" onClick={() => void grade(grader)}>{error ? 'Try again' : `Grade with ${GRADER_NAMES[grader]}`}</Button>}
      </section>
      {isWritten(q) && q.model_answer && (
        <section className="card p-4">
          <h3 className="mb-1">Model answer</h3>
          <Markdown text={q.model_answer} />
        </section>
      )}
    </div>
  );
}
