import { useState } from 'react';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { db, type ExamDraft, type ExamRow, type QuestionRow, type Subject } from '../../db';
import { QUESTION_TYPES, TYPE_LABELS, type ExamProfile, type QuestionType } from '../../format/types';
import { go, href } from '../../route';
import { defaultProfile, drawExam } from '../../services/exam/exam';
import { Button, Dialog, Field, IconButton, plural, toast } from '../ui';

export function ExamPanel({ subject, questions, draft }: { subject: Subject; questions: QuestionRow[]; draft?: ExamDraft }) {
  const [editing, setEditing] = useState(false);
  const profile = subject.profile ?? defaultProfile(questions);
  const drawable = profile.sections.map((s) => ({ ...s, have: questions.filter((q) => q.type === s.type).length }));
  const begin = async () => {
    const drawn = drawExam(profile, questions);
    if (!drawn.items.length) return toast('None of your questions fit this exam format.');
    const id = crypto.randomUUID();
    await db.drafts.put({ id, subjectId: subject.id, startedAt: Date.now(), durationMinutes: profile.duration_minutes, items: drawn.items, answers: {}, flagged: [], position: 0 });
    go(['exam', id]);
  };
  const total = profile.sections.reduce((n, x) => n + x.count, 0);
  const short = drawable.some((x) => x.have < x.count);
  return (
    <section className="card flex flex-col p-5">
      <h2 className="text-xl">Mock exam</h2>
      <p className="mt-1">{profile.duration_minutes} minutes, {plural(total, 'question')}</p>
      <p className="mt-1 text-sm text-muted">Against the clock. You see your score and the answers at the end.</p>
      <details className="mt-3 text-sm">
        <summary className="font-semibold">What is in it{short && <span className="font-normal text-near"> (you have too few questions for some parts)</span>}</summary>
        <ul className="mt-1 text-muted">
          {drawable.map((x, i) => (
            <li key={i}>
              {x.count} {TYPE_LABELS[x.type].toLowerCase()}{x.points_each ? `, ${plural(x.points_each, 'point')} each` : ''}
              {x.have < x.count && <span className="text-near"> (you have {x.have})</span>}
            </li>
          ))}
        </ul>
      </details>
      <div className="mt-auto flex flex-wrap gap-2 pt-5">
        {draft ? <Button kind="primary" onClick={() => go(['exam', draft.id])}>Continue exam</Button> : <Button disabled={!questions.length} onClick={() => void begin()}>Start exam</Button>}
        <Button kind="quiet" disabled={!questions.length} onClick={() => setEditing(true)}>Change format</Button>
      </div>
      {editing && <ProfileDialog start={profile} onClose={() => setEditing(false)} onSave={(p) => void db.subjects.update(subject.id, { profile: p })} />}
    </section>
  );
}

export function PastExams({ exams }: { exams: ExamRow[] }) {
  if (!exams.length) return null;
  return (
    <section>
      <h2 className="mb-3 text-xl">Your mock exam results</h2>
      <ul className="card divide-y divide-line">
        {[...exams].sort((a, b) => b.finishedAt - a.finishedAt).map((e) => (
          <li key={e.id}>
            <a href={href(['result', e.id])} className="flex items-center gap-4 px-5 py-3 hover:bg-pen-soft">
              <span className="flex-1">{new Date(e.finishedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <span className="text-sm text-muted">{plural(e.items.length, 'question')}</span>
              <ChevronRight size={18} className="text-muted" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProfileDialog({ start, onSave, onClose }: { start: ExamProfile; onSave: (p: ExamProfile) => void; onClose: () => void }) {
  const [minutes, setMinutes] = useState(String(start.duration_minutes));
  const [rows, setRows] = useState(start.sections.map((s) => ({ type: s.type as QuestionType, count: String(s.count), points: s.points_each ? String(s.points_each) : '' })));
  const num = (s: string) => Number(s.replace(',', '.'));
  const ok = num(minutes) > 0 && rows.length > 0 && rows.every((r) => Number.isInteger(num(r.count)) && num(r.count) > 0 && (!r.points || num(r.points) > 0));
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const save = () => {
    onSave({ duration_minutes: num(minutes), sections: rows.map((r) => ({ type: r.type, count: num(r.count), ...(r.points && { points_each: num(r.points) }) })) });
    onClose();
  };
  return (
    <Dialog title="Exam format" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={save}>Save</Button></>}>
      <div className="space-y-5">
        <Field label="Minutes"><input className="field max-w-32" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 font-semibold">Parts of the exam</legend>
          <div className="flex gap-2 pr-13 text-sm text-muted" aria-hidden><span className="flex-1">Question type</span><span className="w-18">Number</span><span className="w-18">Points each</span></div>
          {rows.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <select aria-label="Question type" className="field min-w-0 flex-1" value={r.type} onChange={(e) => set(i, { type: e.target.value as QuestionType })}>
                {QUESTION_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
              </select>
              <input aria-label="Number" className="field w-18!" inputMode="numeric" value={r.count} onChange={(e) => set(i, { count: e.target.value })} />
              <input aria-label="Points each" className="field w-18!" inputMode="decimal" placeholder="own" value={r.points} onChange={(e) => set(i, { points: e.target.value })} />
              <IconButton label="Remove part" onClick={() => setRows(rows.filter((_, k) => k !== i))}><Trash2 size={18} /></IconButton>
            </div>
          ))}
          <Button onClick={() => setRows([...rows, { type: 'multiple_choice', count: '5', points: '' }])}><Plus size={18} aria-hidden /> Add part</Button>
        </fieldset>
        <p className="text-sm text-muted">Leave the points empty to use those of each question.</p>
      </div>
    </Dialog>
  );
}
