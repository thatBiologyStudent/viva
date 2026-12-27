import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Flag } from 'lucide-react';
import { db, type Answer, type Attempt, type ExamDraft, type QuestionRow } from '../../db';
import { isWritten, TYPE_LABELS } from '../../format/types';
import { go } from '../../route';
import { examResult, NO_TOPIC, type Tally } from '../../services/exam/exam';
import { currentGrader, gradePending } from '../../services/grading/grade';
import { checkAnswer, isBlank } from '../../services/scoring/score';
import { Button, Confirm, percent, plural } from '../ui';
import { Markdown } from '../ui/Markdown';
import { Page } from '../ui/Page';
import { QuestionView } from '../questions/QuestionView';
import { Review } from '../questions/Review';

const startMode = (row: QuestionRow): Answer => (row.data.type === 'image_label' ? { mode: row.data.modes[row.data.modes.length - 1] } : {});
const points = (n: number) => String(Math.round(n * 10) / 10);

/** Turn the draft into answers and a finished exam, all at once. */
async function handIn(id: string) {
  await db.transaction('rw', [db.drafts, db.exams, db.attempts, db.questions, db.tombstones], async () => {
    const draft = await db.drafts.get(id);
    if (!draft) return; // already handed in
    const now = Date.now();
    const kept = [];
    for (const item of draft.items) {
      const row = await db.questions.get(item.questionId);
      if (!row) continue; // deleted during the exam
      kept.push(item);
      const answer = draft.answers[item.questionId] ?? startMode(row);
      const blank = isBlank(row.data, answer);
      const attempt: Attempt = {
        id: crypto.randomUUID(), questionId: row.id, subjectId: row.subjectId, at: now, mode: 'exam', sessionId: draft.id, counts: true, answer,
        score: isWritten(row.data) ? (blank ? 0 : null) : checkAnswer(row.data, answer, undefined, answer.aspect).score,
      };
      if (isWritten(row.data) && blank) attempt.grade = { by: 'app', marks: row.data.key_points.map(() => 'miss') };
      await db.attempts.put(attempt);
    }
    await db.exams.put({ id: draft.id, subjectId: draft.subjectId, startedAt: draft.startedAt, finishedAt: now, durationMinutes: draft.durationMinutes, items: kept });
    await db.drafts.delete(id);
  });
  go(['result', id], undefined, true);
}

export function ExamPage({ id }: { id: string }) {
  const loaded = useLiveQuery(async () => {
    const draft = await db.drafts.get(id);
    if (!draft) return null;
    const rows = await db.questions.bulkGet(draft.items.map((i) => i.questionId));
    return { draft, rows: new Map(rows.filter((r) => r !== undefined).map((r) => [r.id, r])) };
  }, [id]);
  if (loaded === null) return <Page title="Mock exam" back={[]}><p>This exam is finished or was started on another device.</p></Page>;
  if (!loaded) return <Page title="Mock exam">{null}</Page>;
  return <Running draft={loaded.draft} rows={loaded.rows} />;
}

function Running({ draft, rows }: { draft: ExamDraft; rows: Map<string, QuestionRow> }) {
  const items = draft.items.filter((i) => rows.has(i.questionId));
  const [pos, setPos] = useState(Math.min(draft.position, items.length - 1));
  // Typing updates the screen at once; the database follows.
  const [answers, setAnswers] = useState(draft.answers);
  const [asking, setAsking] = useState<'hand-in' | 'cancel' | null>(null);
  const end = draft.startedAt + draft.durationMinutes * 60_000;
  const [now, setNow] = useState(Date.now());
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const finish = useCallback(() => void writes.current.then(() => handIn(draft.id)), [draft.id]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const over = now >= end;
  useEffect(() => {
    if (over) finish();
  }, [over, finish]);

  if (!items.length) return <Page title="Mock exam" back={['subject', draft.subjectId]}><p>The questions of this exam were deleted.</p><Button className="mt-4" onClick={() => void db.drafts.delete(draft.id)}>Discard exam</Button></Page>;
  const item = items[pos];
  const row = rows.get(item.questionId)!;
  const answer = answers[row.id] ?? startMode(row);
  const answered = (qid: string) => Boolean(answers[qid]) && !isBlank(rows.get(qid)!.data, answers[qid]);
  const open = items.filter((i) => !answered(i.questionId)).length;
  const flagged = draft.flagged.includes(row.id);
  const save = (patch: Partial<ExamDraft>) => (writes.current = writes.current.then(() => db.drafts.update(draft.id, patch)));
  const move = (p: number) => (setPos(p), void save({ position: p }));
  const left = Math.max(0, Math.ceil((end - now) / 1000));
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <Page
      narrow
      back={['subject', draft.subjectId]}
      title="Mock exam"
      actions={
        <>
          <span role="timer" className={`px-3 text-lg font-bold tabular-nums ${left < 300 ? 'text-wrong' : ''}`}>{clock}</span>
          <Button kind={pos === items.length - 1 ? 'primary' : 'plain'} onClick={() => setAsking('hand-in')}>Hand in</Button>
        </>
      }
      footer={
        <>
          <Button aria-pressed={flagged} className={`mr-auto ${flagged ? 'border-near! text-near!' : ''}`} onClick={() => void save({ flagged: flagged ? draft.flagged.filter((f) => f !== row.id) : [...draft.flagged, row.id] })}>
            <Flag size={17} aria-hidden fill={flagged ? 'currentColor' : 'none'} /> {flagged ? 'Flagged' : 'Flag'}
          </Button>
          <Button disabled={pos === 0} onClick={() => move(pos - 1)} aria-label="Previous question"><ChevronLeft size={18} /></Button>
          {pos < items.length - 1 && <Button kind="primary" onClick={() => move(pos + 1)}>Next <ChevronRight size={18} aria-hidden /></Button>}
        </>
      }
    >
      <nav aria-label="Questions" className="mb-6 flex flex-wrap gap-1.5">
        {items.map((i, n) => {
          const flag = draft.flagged.includes(i.questionId);
          const done = answered(i.questionId);
          return (
            <button key={i.questionId} type="button" aria-current={n === pos ? 'step' : undefined} aria-label={`Question ${n + 1}${done ? ', answered' : ''}${flag ? ', flagged' : ''}`} onClick={() => move(n)}
              className={`relative size-10 rounded-md border font-semibold ${n === pos ? 'border-pen ring-2 ring-pen' : 'border-line'} ${done ? 'bg-pen-soft' : 'bg-paper text-muted'}`}>
              {n + 1}
              {flag && <span className="absolute -top-1 -right-1 size-3 rounded-full bg-mark ring-2 ring-paper" />}
            </button>
          );
        })}
      </nav>
      <p className="mb-3 text-sm text-muted">Question {pos + 1} of {items.length}, {TYPE_LABELS[row.type].toLowerCase()}, {plural(item.points, 'point')}</p>
      <QuestionView key={row.id} row={row} answer={answer} seed={`${draft.id}${row.id}`} onChange={(a) => { const next = { ...answers, [row.id]: a }; setAnswers(next); void save({ answers: next }); }} />
      <button type="button" className="mt-10 text-sm text-muted underline" onClick={() => setAsking('cancel')}>Discard this exam</button>
      {asking === 'hand-in' && <Confirm title="Hand in the exam?" action="Hand in" onConfirm={finish} onClose={() => setAsking(null)}>{open ? `${plural(open, 'question')} without an answer. You cannot change answers afterwards.` : 'All questions are answered. You cannot change answers afterwards.'}</Confirm>}
      {asking === 'cancel' && <Confirm danger title="Discard this exam?" action="Discard" onConfirm={() => void writes.current.then(() => db.drafts.delete(draft.id)).then(() => go(['subject', draft.subjectId], undefined, true))} onClose={() => setAsking(null)}>Your answers in it are lost and do not count.</Confirm>}
    </Page>
  );
}

export function ResultPage({ id }: { id: string }) {
  const data = useLiveQuery(async () => {
    const exam = await db.exams.get(id);
    if (!exam) return null;
    const attempts = await db.attempts.where('sessionId').equals(id).toArray();
    const rows = await db.questions.bulkGet(exam.items.map((i) => i.questionId));
    return { exam, attempts, rows: new Map(rows.filter((r) => r !== undefined).map((r) => [r.id, r])) };
  }, [id]);
  const [grading, setGrading] = useState(false);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const waiting = data?.attempts.filter((a) => a.score === null).length ?? 0;

  const grade = useCallback(async () => {
    setNote('');
    if (!(await currentGrader())) return setNote('No AI is set up on this device. Open each answer below and mark it yourself, or set one up in Settings.');
    setGrading(true);
    const r = await gradePending((a) => a.sessionId === id).catch((e: unknown) => ({ done: 0, failed: 1, error: String(e) }));
    setGrading(false);
    if (r.failed) setNote(`Grading stopped: ${r.error}`);
  }, [id]);
  const started = useRef(false);
  useEffect(() => {
    if (waiting > 0 && !started.current) {
      started.current = true;
      void grade();
    }
  }, [waiting, grade]);

  const result = useMemo(() => data && examResult(data.exam.items, data.attempts, data.rows), [data]);
  if (data === null) return <Page title="Result" back={[]}><p>This exam no longer exists.</p></Page>;
  if (!data || !result) return <Page title="Result">{null}</Page>;
  const by = new Map(data.attempts.map((a) => [a.questionId, a]));
  return (
    <Page narrow title="Exam result" back={['subject', data.exam.subjectId]}>
      <p className="font-display text-5xl font-semibold">{result.max ? percent(result.points / result.max) : 'Waiting'}</p>
      <p className="mt-1 text-muted">{points(result.points)} of {points(result.max)} points{waiting > 0 && `, without ${plural(waiting, 'answer')} still to be graded`}</p>
      {waiting > 0 && (
        <div className="mt-4 rounded-lg bg-near-soft p-4" role="status">
          <p>{grading ? 'Grading your written answers…' : note || `${plural(waiting, 'written answer')} to grade.`}</p>
          {!grading && <Button className="mt-3" onClick={() => void grade()}>Grade with AI</Button>}
        </div>
      )}
      <div className="mt-8 grid gap-8 sm:grid-cols-2">
        <Bars title="By topic" list={result.byTopic.length === 1 && result.byTopic[0].key === NO_TOPIC ? [] : result.byTopic} name={(k) => k} />
        <Bars title="By question type" list={result.byType} name={(k) => TYPE_LABELS[k as keyof typeof TYPE_LABELS]} />
      </div>
      <h2 className="mt-9 mb-3 text-xl">Your answers</h2>
      <ol className="space-y-2">
        {data.exam.items.map((item, n) => {
          const row = data.rows.get(item.questionId);
          const a = by.get(item.questionId);
          if (!row || !a) return <li key={item.questionId} className="card px-4 py-3 text-muted">{n + 1}. This question was deleted.</li>;
          const checked = isWritten(row.data) ? null : checkAnswer(row.data, a.answer, a.grade?.settled, a.answer.aspect);
          const typo = checked?.parts.some((p) => p.verdict === 'near' && a.grade?.settled?.[p.id] === undefined);
          const isOpen = open === row.id;
          return (
            <li key={row.id} className="card">
              <button type="button" aria-expanded={isOpen} className="flex w-full items-baseline gap-3 px-4 py-3 text-left" onClick={() => setOpen(isOpen ? null : row.id)}>
                <span className="font-bold">{n + 1}</span>
                <span className="line-clamp-2 min-w-0 flex-1"><Markdown inline text={row.data.prompt} /></span>
                {typo && <span className="shrink-0 rounded bg-near-soft px-2 text-sm text-near">typo?</span>}
                <span className={`shrink-0 font-semibold ${a.score === null ? 'text-muted' : a.score >= 0.75 ? 'text-good' : a.score >= 0.5 ? 'text-near' : 'text-wrong'}`}>{a.score === null ? 'open' : `${points(a.score * item.points)} / ${points(item.points)}`}</span>
              </button>
              {isOpen && <div className="border-t border-line p-4"><Review row={row} attempt={a} seed={`${id}${row.id}`} /></div>}
            </li>
          );
        })}
      </ol>
    </Page>
  );
}

function Bars({ title, list, name }: { title: string; list: Tally[]; name: (k: string) => string }) {
  if (!list.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-lg">{title}</h2>
      <ul className="space-y-3">
        {list.map((t) => (
          <li key={t.key}>
            <div className="flex justify-between gap-3 text-sm"><span>{name(t.key)}</span><span className="text-muted">{points(t.points)} / {points(t.max)}</span></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-pen" style={{ width: `${(t.points / t.max) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
