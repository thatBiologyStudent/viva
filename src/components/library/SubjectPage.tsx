import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, FileUp, Trash2 } from 'lucide-react';
import { db, type Subject } from '../../db';
import { deleteSubject } from '../../db/library';
import { go, href } from '../../route';
import { Button, Confirm, Field, LazyInput, percent, plural, Progress } from '../ui';
import { Page } from '../ui/Page';
import { ExamPanel } from '../exam/ExamPanel';
import { count, dayText, useLibrary } from './stats';

export function SubjectPage({ id, onImport }: { id: string; onImport: () => void }) {
  const lib = useLibrary(id);
  const [removing, setRemoving] = useState(false);
  const exams = useLiveQuery(() => db.exams.where('subjectId').equals(id).toArray(), [id]);
  if (!lib) return <Page title="" back={[]}>{null}</Page>;
  const s = lib.subjects.find((x) => x.id === id);
  if (!s) return <Page title="Not found" back={[]}><p>This subject no longer exists.</p></Page>;
  const save = (patch: Partial<Subject>) => void db.subjects.update(id, patch);
  const c = count(lib.questions, lib.states);
  const topics = [...new Set(lib.questions.map((q) => q.topic))]
    .map((t) => {
      const qs = lib.questions.filter((q) => q.topic === t);
      const scores = qs.map((q) => lib.states.get(q.id)?.lastScore).filter((x) => x != null);
      return { t, c: count(qs, lib.states), weight: qs.reduce((n, q) => n + q.importance, 0), last: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null };
    })
    .sort((a, b) => b.weight - a.weight);
  const decks = [...lib.decks].sort((a, b) => (a.lectureDate ?? '').localeCompare(b.lectureDate ?? '') || a.title.localeCompare(b.title));
  const todo = c.due + c.fresh;

  return (
    <Page title={s.name} back={[]} actions={<Button onClick={onImport}><FileUp size={18} aria-hidden /> Import</Button>}>
      <div className="space-y-9">
        <section className="card p-5">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <p className="text-3xl font-bold">{c.due > 0 ? `${c.due} due` : c.fresh > 0 ? `${c.fresh} new` : 'All caught up'}</p>
              <p className="text-muted">{c.solid} of {plural(c.total, 'question')} solid, {c.learning} in progress, {c.fresh} new</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => go(['practice'], { subject: id, mode: 'weak' })} disabled={!c.total}>Weakest first</Button>
              <Button kind="primary" onClick={() => go(['practice'], { subject: id })} disabled={!c.total}>{todo ? 'Practise' : 'Practise anyway'}</Button>
            </div>
          </div>
          <div className="mt-4"><Progress solid={c.solid} learning={c.learning} total={c.total} /></div>
        </section>

        <section>
          <h2 className="mb-3 text-xl">Lectures</h2>
          {decks.length === 0 && <p className="text-muted">No files yet. Import one to start.</p>}
          <ul className="card divide-y divide-line empty:hidden">
            {decks.map((d) => {
              const dc = count(lib.questions.filter((q) => q.deckId === d.id), lib.states);
              return (
                <li key={d.id}>
                  <a href={href(['deck', d.id])} className="flex items-center gap-4 px-5 py-3.5 hover:bg-pen-soft">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{d.title}</p>
                      <p className="text-sm text-muted">{dayText(d.lectureDate)}, {plural(dc.total, 'question')}{dc.due > 0 && `, ${dc.due} due`}</p>
                    </div>
                    <div className="hidden w-32 sm:block"><Progress solid={dc.solid} learning={dc.learning} total={dc.total} /></div>
                    <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>

        {topics.length > 0 && (
          <section>
            <h2 className="text-xl">Topics</h2>
            <p className="mb-3 text-muted">The most important for the exam come first.</p>
            <ul className="card divide-y divide-line">
              {topics.map(({ t, c: tc, last }) => (
                <li key={t} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                  <span className="min-w-0 flex-1 basis-40 font-semibold">{t || 'Without a topic'}</span>
                  <div className="w-24 sm:w-32"><Progress solid={tc.solid} learning={tc.learning} total={tc.total} /></div>
                  <span className="w-20 text-sm text-muted sm:text-right">{last === null ? 'not yet' : `last ${percent(last)}`}</span>
                  <Button kind="quiet" className="ml-auto px-2! sm:ml-0" onClick={() => go(["practice"], { subject: id, topic: t, mode: 'weak' })}>Practise</Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <ExamPanel subject={s} questions={lib.questions} draft={lib.drafts[0]} exams={exams ?? []} />

        <section>
          <h2 className="mb-3 text-xl">Subject</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><LazyInput value={s.name} onSave={(v) => v.trim() && save({ name: v.trim(), aliases: [...new Set([...s.aliases, s.id])] })} /></Field>
            <Field label="Exam date" hint="Reviews are planned to fit before it."><input type="date" className="field" value={s.examDate ?? ''} onChange={(e) => save({ examDate: e.target.value || undefined })} /></Field>
          </div>
          <Button kind="danger" className="mt-5" onClick={() => setRemoving(true)}><Trash2 size={18} aria-hidden /> Delete subject</Button>
        </section>
      </div>
      {removing && (
        <Confirm danger title={`Delete ${s.name}?`} action="Delete" onClose={() => setRemoving(false)} onConfirm={() => void deleteSubject(id).then(() => go([], undefined, true))}>
          All its lectures, questions and your answers are removed, on synced devices too. This cannot be undone.
        </Confirm>
      )}
    </Page>
  );
}
