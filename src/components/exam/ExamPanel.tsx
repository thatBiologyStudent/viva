import { useState } from 'react';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { db, type ExamDraft, type ExamRow, type QuestionRow, type Subject } from '../../db';
import { QUESTION_TYPES, TYPE_LABELS, type ExamProfile, type QuestionType } from '../../format/types';
import { go, href } from '../../route';
import { defaultProfile, drawExam } from '../../services/exam/exam';
import { Button, Dialog, Field, IconButton, plural, toast } from '../ui';

export function ExamPanel({ subject, questions, draft, exams }: { subject: Subject; questions: QuestionRow[]; draft?: ExamDraft; exams: ExamRow[] }) {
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
  return (
    <section>
      <h2 className="mb-3 text-xl">Mock exam</h2>
      <div className="card p-5">
        <p className="font-semibold">{profile.duration_minutes} minutes{!subject.profile && ', based on the questions you have'}</p>
        <ul className="mt-1 text-muted">
          {drawable.map((s, i) => (
            <li key={i}>
              {s.count} {TYPE_LABELS[s.type].toLowerCase()}{s.points_each ? `, ${plural(s.points_each, 'point')} each` : ''}
              {s.have < s.count && <span className="text-near"> (you have {s.have})</span>}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          {draft ? <Button kind="primary" onClick={() => go(['exam', draft.id])}>Continue exam</Button> : <Button kind="primary" disabled={!questions.length} onClick={() => void begin()}>Start exam</Button>}
          <Button disabled={!questions.length} onClick={() => setEditing(true)}>Change format</Button>
        </div>
      </div>
      {exams.length > 0 && (
        <ul className="card mt-3 divide-y divide-line">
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
      )}
      {editing && <ProfileDialog start={profile} onClose={() => setEditing(false)} onSave={(p) => void db.subjects.update(subject.id, { profile: p })} />}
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
