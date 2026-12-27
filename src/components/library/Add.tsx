import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, FileUp, PenLine } from 'lucide-react';
import { db } from '../../db';
import { createDeck } from '../../db/library';
import type { DeckKind } from '../../format/types';
import { go } from '../../route';
import { saveFile } from '../../services/platform/tauri';
import { Button, Dialog, Field, Segmented, toast } from '../ui';

export async function saveSkill() {
  try {
    const data = new Uint8Array(await (await fetch('/viva-deck.skill')).arrayBuffer());
    if (await saveFile('viva-deck.skill', data)) toast('Skill saved');
  } catch (e) {
    toast(`Could not save the skill: ${e instanceof Error ? e.message : e}`);
  }
}

/** How questions get into the app. The same on the empty start page and behind "Add questions". */
export function AddSteps({ onPick, onWrite, onExample }: { onPick: () => void; onWrite: () => void; onExample?: () => void }) {
  return (
    <>
    <ol className="space-y-5">
      <li>
        <h3>1. Give the skill to your AI, once</h3>
        <p className="mb-2 text-muted">It teaches Claude, Vibe or any tool that reads Claude skills how to write question files.</p>
        <Button onClick={() => void saveSkill()}><Download size={18} aria-hidden /> Save the skill</Button>
      </li>
      <li>
        <h3>2. Ask your AI for questions</h3>
        <p className="text-muted">Give it your summary and past exams, and say “Make a Viva file for this lecture”. You get one .viva file per lecture. For a whole past exam, say “Make a Viva file of this past exam”.</p>
      </li>
      <li>
        <h3>3. Open the files here</h3>
        <p className="mb-2 text-muted">Choose them, or drop them anywhere in this window. They are sorted by subject.</p>
        <div className="flex flex-wrap gap-2">
          <Button kind="primary" onClick={onPick}><FileUp size={18} aria-hidden /> Choose files</Button>
          {onExample && <Button kind="quiet" onClick={onExample}>Try an example</Button>}
        </div>
      </li>
    </ol>
    <div className="mt-6 border-t border-line pt-5">
      <h3>Or write them yourself</h3>
      <p className="mb-2 text-muted">No AI needed. You can also add your own questions to any lecture you have.</p>
      <Button onClick={onWrite}><PenLine size={18} aria-hidden /> Write my own</Button>
    </div>
    </>
  );
}

export function AddDialog({ onPick, onWrite, onClose }: { onPick: () => void; onWrite: () => void; onClose: () => void }) {
  return (
    <Dialog title="Add questions" onClose={onClose}>
      <AddSteps onPick={() => (onClose(), onPick())} onWrite={onWrite} />
    </Dialog>
  );
}

/** A lecture or past exam to write questions into. `subjectId`: where the student is right now. */
export function WriteDialog({ subjectId, onClose }: { subjectId?: string; onClose: () => void }) {
  const subjects = useLiveQuery(() => db.subjects.orderBy('id').toArray(), []);
  const [chosen, setChosen] = useState<string | undefined>(subjectId);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [kind, setKind] = useState<DeckKind>('lecture');
  if (!subjects) return null;
  const existing = subjects.find((s) => s.id === (chosen ?? subjects[0]?.id));
  const subject = existing?.name ?? name.trim();
  const create = async () => {
    try {
      const id = await createDeck({ subject, title, kind, date });
      onClose();
      go(['new', id]);
    } catch (e) {
      toast(`Could not create it: ${e instanceof Error ? e.message : e}`);
    }
  };
  return (
    <Dialog title="Write my own" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!subject || !title.trim()} onClick={() => void create()}>Continue</Button></>}>
      <div className="space-y-5">
        {subjects.length > 0 && (
          <Field label="Subject">
            <select className="field" value={existing?.id ?? ''} onChange={(e) => setChosen(e.target.value)}>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="">New subject</option>
            </select>
          </Field>
        )}
        {!existing && <Field label={subjects.length ? 'Name of the new subject' : 'Subject'}><input className="field" value={name} onChange={(e) => setName(e.target.value)} /></Field>}
        <Segmented label="What are the questions from?" value={kind} options={[{ value: 'lecture', label: 'Lecture' }, { value: 'past_exam', label: 'Past exam' }]} onChange={setKind} />
        <Field label={kind === 'lecture' ? 'Title of the lecture' : 'Name of the exam'}><input className="field" placeholder={kind === 'lecture' ? 'For example: Osmosis' : 'For example: Exam winter 2024'} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Date (optional)"><input type="date" className="field w-auto!" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}
