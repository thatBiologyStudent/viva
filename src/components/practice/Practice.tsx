import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil } from 'lucide-react';
import { db, getSettings, type Answer, type Attempt, type QuestionRow } from '../../db';
import { isWritten, TYPE_LABELS } from '../../format/types';
import { go, href } from '../../route';
import { allStates, buildQueue, GOOD_ENOUGH, questionState, weakest, type Goal, type QuestionState } from '../../services/schedule/schedule';
import { checkAnswer, isBlank } from '../../services/scoring/score';
import { Button, Importance, percent, plural, Progress } from '../ui';
import { Markdown } from '../ui/Markdown';
import { Page } from '../ui/Page';
import { returnText } from '../library/stats';
import { QuestionView } from '../questions/QuestionView';
import { Review } from '../questions/Review';

export interface Scope {
  subject?: string;
  deck?: string;
  topic?: string;
  question?: string;
  /** Only questions from past exam files. */
  past?: string;
  /** `due`: what the schedule says. `weak`: the weakest, whether due or not. */
  mode: 'due' | 'weak';
}

interface Session {
  id: string;
  total: number;
  /** Ids still to come, the current one first. */
  queue: string[];
  rows: Map<string, QuestionRow>;
  /** Where each question stood when the session began. */
  before: Map<string, QuestionState>;
  goals: Map<string, Goal>;
}

async function start(scope: Scope): Promise<Session> {
  const { sessionSize } = await getSettings();
  let rows = scope.deck ? await db.questions.where('deckId').equals(scope.deck).toArray() : scope.subject ? await db.questions.where('subjectId').equals(scope.subject).toArray() : await db.questions.toArray();
  if (scope.past) {
    const past = new Set((await db.decks.toArray()).filter((d) => d.kind === 'past_exam').map((d) => d.id));
    rows = rows.filter((r) => past.has(r.deckId));
  }
  if (scope.question) rows = rows.filter((r) => r.id === scope.question);
  if (scope.topic !== undefined) rows = rows.filter((r) => r.topic === scope.topic);
  const ids = new Set(rows.map((r) => r.id));
  const attempts = (await db.attempts.toArray()).filter((a) => ids.has(a.questionId));
  const goals = new Map<string, Goal>((await db.subjects.toArray()).map((s) => [s.id, s]));
  const states = allStates(rows, attempts, goals);
  let picked = scope.mode === 'due' ? buildQueue(rows, states, sessionSize) : [];
  if (picked.length === 0) picked = weakest(rows, states, sessionSize);
  return {
    id: crypto.randomUUID(),
    total: picked.length,
    queue: picked.map((r) => r.id),
    rows: new Map(picked.map((r) => [r.id, r])),
    before: states,
    goals,
  };
}

export function Practice({ scope }: { scope: Scope }) {
  const [session, setSession] = useState<Session | null>(null);
  const [run, setRun] = useState(0);
  const key = JSON.stringify(scope);
  useEffect(() => {
    let live = true;
    void start(JSON.parse(key) as Scope).then((s) => live && setSession(s));
    return () => void (live = false);
  }, [key, run]);
  const back = scope.deck ? ['deck', scope.deck] : scope.subject ? ['subject', scope.subject] : [];
  if (!session) return <Page title="Practice" back={back}>{null}</Page>;
  if (session.total === 0) return <Page title="Practice" back={back} narrow><p>There are no questions here yet.</p></Page>;
  if (session.queue.length === 0) return <Summary session={session} back={back} again={() => (setSession(null), setRun(run + 1))} />;
  return <Step key={`${session.id}-${session.queue[0]}`} session={session} back={back} onDone={setSession} />;
}

function Step({ session, back, onDone }: { session: Session; back: string[]; onDone: (s: Session) => void }) {
  const id = session.queue[0];
  const row = useLiveQuery(() => db.questions.get(id), [id]) ?? session.rows.get(id)!;
  const q = row.data;
  const [attemptId] = useState(() => crypto.randomUUID());
  const attempt = useLiveQuery(() => db.attempts.get(attemptId), [attemptId]);
  const [answer, setAnswer] = useState<Answer>(() => {
    if (q.type !== 'image_label') return {};
    return { mode: q.modes[(session.before.get(id)?.attempts ?? 0) % q.modes.length] };
  });
  const saving = useRef(false);
  const top = useRef<HTMLDivElement>(null);

  const submit = async (a: Answer) => {
    if (saving.current) return;
    saving.current = true;
    const blank = isBlank(q, a);
    const written = isWritten(q);
    const score = written ? (blank ? 0 : null) : checkAnswer(q, a, undefined, a.aspect).score;
    const record: Attempt = {
      id: attemptId, questionId: id, subjectId: row.subjectId, at: Date.now(), score, mode: 'practice', sessionId: session.id, counts: true, answer: a,
    };
    if (written && blank) record.grade = { by: 'app', marks: q.key_points.map(() => 'miss') };
    await db.attempts.put(record);
  };

  const next = () => {
    if (attempt) onDone({ ...session, queue: session.queue.slice(1) });
  };

  const primary = useRef<() => void>(() => undefined);
  primary.current = attempt ? next : () => !isBlank(q, answer) && void submit(answer);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const t = e.target as HTMLElement;
      const strong = e.metaKey || e.ctrlKey;
      if (e.key === 'Enter' && (strong || !t.closest('textarea, button, a, [role=radio]'))) {
        e.preventDefault();
        primary.current();
      } else if (!strong && /^[1-9]$/.test(e.key) && !t.closest('input:not([type=radio]):not([type=checkbox]), textarea')) {
        document.querySelector<HTMLInputElement>(`input[data-choice="${e.key}"]:not(:disabled)`)?.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // `void` matters: newer browsers return a promise here, which React would take for a cleanup function.
  useEffect(() => void top.current?.scrollIntoView({ block: 'start' }), []);
  useEffect(() => {
    if (!attempt) document.querySelector<HTMLElement>('input[data-answer], textarea')?.focus({ preventScroll: true });
  }, [Boolean(attempt)]);

  const left = session.queue.length;
  const pending = attempt?.score === null;
  const goal = session.goals.get(row.subjectId);
  const after = useLiveQuery(async () => attempt && questionState(await db.attempts.where('questionId').equals(id).toArray(), goal), [attempt, id]);
  return (
    <Page
      narrow
      back={back}
      title={`${plural(left, 'question')} left`}
      actions={<a href={href(['edit', id])} aria-label="Edit this question" title="Edit this question" className="inline-flex size-11 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-ink"><Pencil size={18} /></a>}
      footer={
        attempt ? (
          <>
            <span className="mr-auto text-sm text-muted">{pending ? 'Not graded yet. You can do it later.' : after && returnText(after)}</span>
            {left > 1 && <Button kind="quiet" onClick={() => onDone({ ...session, queue: [] })}>Stop here</Button>}
            <Button kind="primary" className="min-w-32" onClick={next}>{pending ? 'Grade later' : 'Next'}</Button>
          </>
        ) : (
          <>
            <Button kind="quiet" onClick={() => void submit({ aspect: answer.aspect, mode: answer.mode })}>I don't know</Button>
            <Button kind="primary" className="min-w-32" disabled={isBlank(q, answer)} onClick={() => void submit(answer)}>Check</Button>
          </>
        )
      }
    >
      <div ref={top} className="mb-5 space-y-3">
        <Progress solid={session.total - left} learning={0} total={session.total} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
          <span>{TYPE_LABELS[q.type]}</span>
          {row.topic && <span>{row.topic}</span>}
          <span>{plural(q.points, 'point')}</span>
          <Importance value={row.importance} reason={q.importance_reason} text />
          {session.before.get(id)?.lastScore != null && <span>Last time {percent(session.before.get(id)!.lastScore!)}</span>}
        </div>
      </div>
      {attempt ? <Review row={row} attempt={attempt} seed={attemptId} autoGrade /> : <QuestionView row={row} answer={answer} onChange={setAnswer} seed={attemptId} allowModeChange />}
    </Page>
  );
}

function Summary({ session, back, again }: { session: Session; back: string[]; again: () => void }) {
  const live = useLiveQuery(() => db.attempts.where('sessionId').equals(session.id).toArray(), [session.id]);
  const { graded, waiting, missed, fresh, better } = useMemo(() => {
    const all = live ?? [];
    const g = all.filter((a) => a.score !== null);
    return {
      graded: g, waiting: all.length - g.length, missed: g.filter((a) => Math.round(a.score! * 100) < (session.goals.get(a.subjectId)?.goodEnough ?? GOOD_ENOUGH)).sort((a, b) => a.score! - b.score!),
      fresh: all.filter((a) => session.before.get(a.questionId)?.status === 'new').length,
      better: g.filter((a) => a.score! > (session.before.get(a.questionId)?.lastScore ?? 1)).length,
    };
  }, [live, session]);
  const average = graded.length ? graded.reduce((s, a) => s + a.score!, 0) / graded.length : 0;
  return (
    <Page
      narrow
      back={back}
      title="Session done"
      footer={
        <>
          <Button onClick={again}>Keep going</Button>
          <Button kind="primary" onClick={() => go(back)}>Finish</Button>
        </>
      }
    >
      <p className="font-display text-5xl font-semibold">{percent(average)}</p>
      <p className="mt-1 text-muted">on average, over {plural(graded.length, 'question')}{waiting > 0 && `. ${plural(waiting, 'answer')} not graded`}.</p>
      {(fresh > 0 || better > 0) && <p className="mt-3 font-semibold">{[fresh && `${fresh} new`, better && `${better} better than last time`].filter(Boolean).join(', ')}</p>}
      {missed.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-lg">Not good enough yet</h2>
          <p className="mb-3 text-muted">These come back in the next days, the worst first.</p>
          <ul className="card divide-y divide-line">
            {missed.map((a) => (
              <li key={a.id} className="flex items-baseline justify-between gap-4 px-4 py-3">
                <span className="line-clamp-2"><Markdown inline text={session.rows.get(a.questionId)?.data.prompt ?? ''} /></span>
                <span className="shrink-0 text-muted">{percent(a.score!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
