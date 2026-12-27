import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, Plus, Settings2, Trash2 } from 'lucide-react';
import { db, type DeckRow, type Subject } from '../../db';
import { deleteSubject } from '../../db/library';
import { go, href } from '../../route';
import { Button, Confirm, Dialog, Field, IconButton, LazyInput, Legend, percent, plural, Progress, toast } from '../ui';
import { Page } from '../ui/Page';
import { ExamPanel, PastExams } from '../exam/ExamPanel';
import { GOOD_ENOUGH } from '../../services/schedule/schedule';
import { count, dayText, examText, todoText, useLibrary } from './stats';

export function SubjectPage({ id, onAdd }: { id: string; onAdd: () => void }) {
  const lib = useLibrary(id);
  const [open, setOpen] = useState<'options' | 'remove'>();
  const exams = useLiveQuery(() => db.exams.where('subjectId').equals(id).toArray(), [id]);
  if (!lib) return <Page title="" back={[]}>{null}</Page>;
  const s = lib.subjects.find((x) => x.id === id);
  if (!s) return <Page title="Not found" back={[]}><p>This subject no longer exists.</p></Page>;
  const save = (patch: Partial<Subject>) => void db.subjects.update(id, patch);
  const c = count(lib.questions, lib.states);
  const isPast = new Set(lib.decks.filter((d) => d.kind === 'past_exam').map((d) => d.id));
  // Past exam questions often have no topic. They have a section of their own, so they are not listed as "Without a topic".
  const byTopic = lib.questions.filter((q) => q.topic || !isPast.has(q.deckId));
  const topics = [...new Set(byTopic.map((q) => q.topic))]
    .map((t) => {
      const qs = byTopic.filter((q) => q.topic === t);
      const scores = qs.map((q) => lib.states.get(q.id)?.lastScore).filter((x) => x != null);
      return { t, c: count(qs, lib.states), weight: qs.reduce((n, q) => n + q.importance, 0), last: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null };
    })
    .sort((a, b) => b.weight - a.weight);
  const decks = [...lib.decks].sort((a, b) => (a.lectureDate ?? '').localeCompare(b.lectureDate ?? '') || a.title.localeCompare(b.title));
  const lectures = decks.filter((d) => !isPast.has(d.id));
  const past = decks.filter((d) => isPast.has(d.id)).reverse();
  const todo = c.due + c.fresh + c.check;
  const remove = () => {
    go([], undefined, true);
    void deleteSubject(id).then(() => toast(`Deleted ${s.name}`), (e) => toast(`Could not delete it: ${e instanceof Error ? e.message : e}`));
  };
  const deckList = (list: DeckRow[]) => (
    <ul className="card divide-y divide-line empty:hidden">
      {list.map((d) => {
        const dc = count(lib.questions.filter((q) => q.deckId === d.id), lib.states);
        return (
          <li key={d.id}>
            <a href={href(['deck', d.id])} className="flex items-center gap-4 px-5 py-3.5 hover:bg-raised">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{d.title}</p>
                <p className="text-sm text-muted">{dayText(d.lectureDate)}, {plural(dc.total, 'question')}{dc.due > 0 && `, ${dc.due} to repeat`}</p>
              </div>
              <div className="hidden w-32 sm:block"><Progress solid={dc.solid} learning={dc.learning} total={dc.total} /></div>
              <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
            </a>
          </li>
        );
      })}
    </ul>
  );

  return (
    <Page
      title={s.name}
      back={[]}
      actions={
        <>
          <Button className="lg:hidden" onClick={onAdd} aria-label="Add questions"><Plus size={18} aria-hidden /> <span className="max-sm:hidden">Add questions</span></Button>
          <IconButton label="Subject options" onClick={() => setOpen('options')}><Settings2 size={20} /></IconButton>
        </>
      }
    >
      <div className="space-y-9">
        <div className="space-y-4">
          <label className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">{examText(s.examDate) ?? 'When is the exam?'}</span>
            <input type="date" className="field w-auto!" value={s.examDate ?? ''} onChange={(e) => save({ examDate: e.target.value || undefined })} />
            {!s.examDate && <span className="text-sm text-muted">Repeats are then planned to fit before it.</span>}
          </label>
          <label className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">Good enough at</span>
            <select className="field w-auto!" value={s.goodEnough ?? GOOD_ENOUGH} onChange={(e) => save({ goodEnough: Number(e.target.value) })}>
              {[50, 55, 60, 65, 70, 75, 80, 85, 90].map((v) => <option key={v} value={v}>{v} %</option>)}
            </select>
            <span className="text-sm text-muted">Questions you answer this well are done. You can change it at any time.</span>
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            <section className="card flex flex-col p-5">
              <h2 className="text-xl">Practise</h2>
              <p className="mt-1">{todoText(c)}</p>
              <p className="mt-1 text-sm text-muted">{c.fresh ? 'First every question once, without repeats. Stop whenever you like and continue later.' : 'The worse an answer was, the sooner it comes back.'}</p>
              <div className="mt-4 mb-2"><Progress solid={c.solid} learning={c.learning} total={c.total} /></div>
              <Legend solid={c.solid} learning={c.learning} fresh={c.fresh} />
              <div className="mt-auto flex flex-wrap gap-2 pt-5">
                <Button kind={todo ? 'primary' : 'plain'} onClick={() => go(['practice'], { subject: id })} disabled={!c.total}>{todo ? 'Practise' : 'Practise anyway'}</Button>
                {c.learning > 0 && <Button onClick={() => go(['practice'], { subject: id, mode: 'weak' })}>Only my weakest</Button>}
              </div>
            </section>
            <ExamPanel subject={s} questions={lib.questions} draft={lib.drafts[0]} />
          </div>
        </div>

        <section>
          <h2 className="mb-3 text-xl">Lectures</h2>
          {lectures.length === 0 && <p className="text-muted">No lectures yet. Use “Add questions” to start.</p>}
          {deckList(lectures)}
        </section>

        {past.length > 0 && (
          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl">Past exams</h2>
                <p className="text-muted">Open one to take it in full, against the clock.</p>
              </div>
              <Button onClick={() => go(['practice'], { subject: id, past: '1' })}>Practise their questions</Button>
            </div>
            {deckList(past)}
          </section>
        )}

        {topics.length > 0 && (
          <section>
            <h2 className="text-xl">Topics</h2>
            <p className="mb-3 text-muted">The most important for the exam come first, with your latest score.</p>
            <ul className="card divide-y divide-line">
              {topics.map(({ t, c: tc, last }) => (
                <li key={t} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                  <span className="min-w-0 flex-1 basis-40 font-semibold">{t || 'Without a topic'}</span>
                  <div className="w-24 sm:w-32"><Progress solid={tc.solid} learning={tc.learning} total={tc.total} /></div>
                  <span className="w-24 text-sm text-muted sm:text-right">{last === null ? 'Not started' : percent(last)}</span>
                  <Button kind="quiet" className="ml-auto px-2! text-pen! sm:ml-0" onClick={() => go(['practice'], { subject: id, topic: t })}>Practise</Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <PastExams exams={exams ?? []} />

        <Button kind="danger" onClick={() => setOpen('remove')}><Trash2 size={18} aria-hidden /> Delete subject</Button>
      </div>
      {open === 'options' && (
        <Dialog title="Subject options" onClose={() => setOpen(undefined)} footer={<Button kind="primary" onClick={() => setOpen(undefined)}>Done</Button>}>
          <Field label="Name"><LazyInput value={s.name} onSave={(v) => v.trim() && save({ name: v.trim(), aliases: [...new Set([...s.aliases, s.id])] })} /></Field>
        </Dialog>
      )}
      {open === 'remove' && (
        <Confirm danger title={`Delete ${s.name}?`} action="Delete" onClose={() => setOpen(undefined)} onConfirm={remove}>
          {plural(lib.decks.length, 'file')} with {plural(lib.questions.length, 'question')} and your answers to them are removed, on synced devices too. This cannot be undone.
        </Confirm>
      )}
    </Page>
  );
}
