import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ImagePlus, Plus, TextSelect, Trash2 } from 'lucide-react';
import { db, type QuestionRow } from '../../db';
import { createQuestion, deleteQuestion, saveQuestion } from '../../db/library';
import { gapIds, LABEL_MODES, TYPE_LABELS, type ChoiceOption, type FillGaps, type Gap, type KeyPoint, type NumericAnswer, type Question } from '../../format/types';
import { validateQuestion, type Issue } from '../../format/validate';
import { pickFiles } from '../library/Import';
import { Button, Confirm, Field, IconButton, Importance, Segmented, Switch, toast } from '../ui';
import { Page } from '../ui/Page';
import { ImageEditor } from './ImageEditor';
import { readPicture, type Picture } from './picture';

/** The checks speak the language of the file format; someone filling in a form needs this instead. */
const HELP: Record<string, string> = {
  q_prompt: 'Write the question.',
  q_points: 'The points must be a number above 0.',
  options_count: 'Give at least two options.',
  options_correct: 'Tick the right option.',
  gaps_mismatch: 'Make at least one gap in the text, and use each gap number once.',
  gap_accepted: 'Give every gap its answer.',
  answer_missing: 'Give the right answer.',
  list_required: 'You cannot ask for more answers than there are.',
  model_answer: 'Write a model answer.',
  key_points: 'Write at least one key point, each with points above 0.',
  image_file: 'Choose a picture.',
  modes: 'Choose at least one way to answer.',
  targets_empty: 'Add at least one marker.',
  target_accepted: 'Give every marker a name.',
};
const explain = (issues: Issue[]) => {
  // Without a picture there can be no markers yet, so do not ask for them.
  const list = issues.some((i) => i.code === 'image_file') ? issues.filter((i) => !i.code.startsWith('target')) : issues;
  return [...new Set(list.map((i) => HELP[i.code] ?? i.message))];
};

const split = (s: string) => s.split(/; ?/);
const clean = (l: string[]) => l.map((x) => x.trim()).filter(Boolean);
const toNumber = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')));

/** Drop the blanks that half-typed lists leave behind. */
function tidy(q: Question): Question {
  const out = structuredClone(q);
  if (out.type === 'multiple_choice') out.options = out.options.filter((o) => o.text.trim());
  if (out.type === 'image_label') out.targets.forEach((t) => (t.accepted = clean(t.accepted)));
  if (out.type === 'fill_gaps') {
    const used = gapIds(out.text);
    out.gaps = out.gaps.filter((g) => used.includes(g.id));
    out.gaps.forEach((g) => g.accepted && (g.accepted = clean(g.accepted)));
  }
  if (out.type === 'short_answer') {
    if (out.accepted) out.accepted = clean(out.accepted);
    if (out.list) out.list.items = out.list.items.map(clean).filter((i) => i.length);
  }
  if ('distractors' in out && out.distractors) out.distractors = clean(out.distractors);
  if ('key_points' in out && out.key_points) out.key_points = out.key_points.filter((k) => k.text.trim());
  return out;
}

export function Editor({ id }: { id: string }) {
  const [row, setRow] = useState<QuestionRow | null>();
  useEffect(() => void db.questions.get(id).then((r) => setRow(r ?? null)), [id]);
  if (row === undefined) return <Page title="Edit question">{null}</Page>;
  if (row === null) return <Page title="Not found" back={[]}><p>This question no longer exists.</p></Page>;
  return <Form key={id} row={row} />;
}

/** `isNew`: nothing is stored yet; `onDone` gets the saved question, or null when cancelled. */
export function Form({ row, isNew, onDone }: { row: QuestionRow; isNew?: boolean; onDone?: (saved: Question | null, again?: boolean) => void }) {
  const [picture, setPicture] = useState<Picture>();
  const busy = useRef(false);
  const topicList = useId();
  const topics = useLiveQuery(async () => [...new Set((await db.questions.where('subjectId').equals(row.subjectId).toArray()).map((r) => r.topic))].filter(Boolean).sort(), [row.subjectId]);
  const [q, setQ] = useState<Question>(row.data);
  const [problems, setProblems] = useState<string[]>([]);
  const [removing, setRemoving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  useEffect(() => setProblems([]), [q]);
  const changed = JSON.stringify(q) !== JSON.stringify(row.data);
  const set = (patch: Partial<Question>) => setQ({ ...q, ...patch } as Question);
  const leave = () => (onDone ? onDone(null) : history.length > 1 ? history.back() : (location.hash = '#/'));
  const choose = async () => {
    const [f] = await pickFiles(false);
    if (!f) return;
    try {
      const p = await readPicture(f);
      setPicture(p);
      // Covers and markers belong to the old picture.
      setQ((x) => ({ ...x, image: { file: p.file }, ...(x.type === 'image_label' && { targets: x.targets.map((t) => ({ ...t, polygon: undefined })) }) }) as Question);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };
  const save = async (again?: boolean) => {
    const next = tidy(q);
    const issues = validateQuestion(next);
    setProblems(explain(issues));
    if (issues.length || busy.current) return;
    busy.current = true;
    try {
      if (isNew) await createQuestion(row.deckId, next, picture?.blob);
      else await saveQuestion(row.id, next, undefined, picture?.blob);
      toast('Saved');
      if (onDone) onDone(next, again);
      else leave();
    } catch (e) {
      setProblems([`Not saved: ${e instanceof Error ? e.message : e}`]);
    } finally {
      busy.current = false;
    }
  };
  return (
    <Page
      narrow
      title={`${isNew ? 'New' : 'Edit'}: ${TYPE_LABELS[q.type].toLowerCase()}`}
      back={['deck', row.deckId]}
      footer={
        <>
          {problems.length > 0 && <div role="alert" className="mr-auto max-w-md text-sm text-wrong">{problems.join(' ')}</div>}
          <Button onClick={() => (changed ? setDiscarding(true) : leave())}>{isNew ? 'Back' : 'Cancel'}</Button>
          {isNew && <Button disabled={!changed} onClick={() => void save(true)}>Save and write another</Button>}
          <Button kind="primary" disabled={!changed} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <div className="space-y-6">
        <Area label="Question" value={q.prompt} onChange={(prompt) => set({ prompt })} />
        <Body q={q} row={row} set={set} picture={picture?.blob} choose={() => void choose()} />
        {q.type !== 'image_label' && q.image && <ImageEditor imageId={row.imageId} blob={picture?.blob} image={q.image} onImage={(image) => set({ image })} />}
        {q.type !== 'image_label' && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void choose()}><ImagePlus size={18} aria-hidden /> {q.image ? 'Change picture' : 'Add a picture'}</Button>
            {q.image && <Button kind="danger" onClick={() => (setPicture(undefined), set({ image: undefined }))}><Trash2 size={18} aria-hidden /> Remove picture</Button>}
          </div>
        )}
        <Area label="Explanation" hint="Shown after answering." value={q.explanation ?? ''} onChange={(v) => set({ explanation: v || undefined })} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Topic"><input className="field" list={topicList} value={q.topic ?? ''} onChange={(e) => set({ topic: e.target.value || undefined })} /></Field>
          <Field label="Points"><NumberInput value={q.points} onChange={(points) => set({ points })} /></Field>
          <div>
            <span className="mb-1 block font-semibold">Importance</span>
            <Segmented label="Importance" value={String(q.importance)} options={['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v }))} onChange={(v) => set({ importance: Number(v) })} />
            <p className="mt-1 text-sm text-muted"><Importance value={q.importance} text /></p>
          </div>
        </div>
        <datalist id={topicList}>{topics?.map((t) => <option key={t} value={t} />)}</datalist>
        {!isNew && <Button kind="danger" onClick={() => setRemoving(true)}><Trash2 size={18} aria-hidden /> Delete question</Button>}
      </div>
      {discarding && <Confirm danger title={isNew ? 'Discard this question?' : 'Discard your changes?'} action="Discard" onClose={() => setDiscarding(false)} onConfirm={leave}>It is not saved yet.</Confirm>}
      {removing && <Confirm danger title="Delete this question?" action="Delete" onClose={() => setRemoving(false)} onConfirm={() => void deleteQuestion(row.id).then(leave)}>Your answers to it are removed too. {row.own ? 'You wrote it yourself, so it cannot be brought back.' : 'It comes back if you import the file again.'}</Confirm>}
    </Page>
  );
}

function Area({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  return <Field label={label} hint={hint}><textarea className="field" rows={Math.min(10, Math.max(2, Math.ceil(value.length / 70)))} value={value} onChange={(e) => onChange(e.target.value)} /></Field>;
}

function NumberInput({ value, onChange, label }: { value: number | undefined; onChange: (v: number) => void; label?: string }) {
  const [text, setText] = useState(value === undefined || Number.isNaN(value) ? '' : String(value));
  return <input aria-label={label} className="field" inputMode="decimal" value={text} onChange={(e) => (setText(e.target.value), onChange(toNumber(e.target.value)))} />;
}

function Words({ label, hint, value, onChange }: { label: string; hint?: string; value: string[]; onChange: (v: string[]) => void }) {
  return <Field label={label} hint={hint ?? 'If several are right, separate them with a semicolon.'}><input className="field" value={value.join('; ')} onChange={(e) => onChange(split(e.target.value))} /></Field>;
}

function Numeric({ value, onChange }: { value: NumericAnswer; onChange: (v: NumericAnswer) => void }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <Field label="Number"><NumberInput value={value.value} onChange={(v) => onChange({ ...value, value: v })} /></Field>
      <Field label="Tolerance"><NumberInput value={value.tolerance} onChange={(v) => onChange({ ...value, tolerance: Number.isNaN(v) ? undefined : v })} /></Field>
      <Field label="Unit"><input className="field" value={value.unit ?? ''} onChange={(e) => onChange({ ...value, unit: e.target.value || undefined })} /></Field>
    </div>
  );
}

function Rows<T>({ label, list, onChange, blank, children, min = 1 }: { label: string; list: T[]; onChange: (l: T[]) => void; blank: () => T; children: (item: T, set: (v: T) => void, i: number) => ReactNode; min?: number }) {
  return (
    <fieldset>
      <legend className="mb-2 font-semibold">{label}</legend>
      <div className="space-y-3">
        {list.map((item, i) => (
          <div key={i} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">{children(item, (v) => onChange(list.map((x, k) => (k === i ? v : x))), i)}</div>
            <IconButton label="Remove" disabled={list.length <= min} onClick={() => onChange(list.filter((_, k) => k !== i))}><Trash2 size={18} /></IconButton>
          </div>
        ))}
        <Button onClick={() => onChange([...list, blank()])}><Plus size={18} aria-hidden /> Add</Button>
      </div>
    </fieldset>
  );
}

function KeyPoints({ list, onChange }: { list: KeyPoint[]; onChange: (l: KeyPoint[]) => void }) {
  return (
    <Rows label="Key points" list={list} onChange={onChange} blank={() => ({ text: '', points: 1 })}>
      {(k, setK) => (
        <div className="flex gap-2">
          <input className="field" aria-label="Key point" value={k.text} onChange={(e) => setK({ ...k, text: e.target.value })} />
          <div className="w-20 shrink-0"><NumberInput label="Points" value={k.points} onChange={(points) => setK({ ...k, points })} /></div>
        </div>
      )}
    </Rows>
  );
}

/** The text with its gaps. Marking a word and pressing the button is easier than typing the markers. */
function GapText({ q, onChange }: { q: FillGaps; onChange: (p: Pick<FillGaps, 'text' | 'gaps'>) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const update = (text: string, known: Gap[] = q.gaps) => {
    // Answers of a gap whose marker is gone are kept until saving, in case it is only being retyped.
    const added = [...new Set(gapIds(text))].filter((id) => !known.some((g) => g.id === id));
    onChange({ text, gaps: [...known, ...added.map((id): Gap => ({ id, accepted: [''] }))] });
  };
  const make = () => {
    const el = box.current!;
    let [from, to] = [el.selectionStart, el.selectionEnd];
    const picked = q.text.slice(from, to);
    if (picked.includes('{') || picked.includes('}')) return toast('There is already a gap in the part you marked.');
    // Leave spaces around the word where they are.
    from += picked.length - picked.trimStart().length;
    to = from + picked.trim().length;
    const used = gapIds(q.text);
    let n = 1;
    while (used.includes(String(n))) n++;
    const id = String(n);
    update(`${q.text.slice(0, from)}{{${id}}}${q.text.slice(to)}`, [...q.gaps.filter((g) => g.id !== id), { id, accepted: [picked.trim()] }]);
  };
  return (
    <div className="space-y-2">
      <Field label="Text" hint="Write the full text, mark a word and press “Make a gap”."><textarea ref={box} className="field" rows={5} value={q.text} onChange={(e) => update(e.target.value)} /></Field>
      <Button onMouseDown={(e) => e.preventDefault()} onClick={make}><TextSelect size={18} aria-hidden /> Make a gap</Button>
    </div>
  );
}

function Body({ q, row, set, picture, choose }: { q: Question; row: QuestionRow; set: (p: Partial<Question>) => void; picture?: Blob; choose: () => void }) {
  switch (q.type) {
    case 'multiple_choice':
      return (
        <Rows label="Options (tick the right ones)" min={2} list={q.options} onChange={(options) => set({ options })} blank={(): ChoiceOption => ({ text: '' })}>
          {(o, setO) => (
            <div className="flex items-start gap-3">
              <input type="checkbox" aria-label="Right answer" className="mt-3 size-5 accent-(--pen)" checked={Boolean(o.correct)} onChange={(e) => setO({ ...o, correct: e.target.checked || undefined })} />
              <div className="flex-1 space-y-1">
                <input className="field" aria-label="Option" value={o.text} onChange={(e) => setO({ ...o, text: e.target.value })} />
                <input className="field text-sm" aria-label="Why" placeholder="Why it is right or wrong" value={o.why ?? ''} onChange={(e) => setO({ ...o, why: e.target.value || undefined })} />
              </div>
            </div>
          )}
        </Rows>
      );
    case 'fill_gaps':
      return (
        <>
          <GapText q={q} onChange={set} />
          {q.gaps.map((g, i) => {
            if (!gapIds(q.text).includes(g.id)) return null;
            const setGap = (n: Gap) => set({ gaps: q.gaps.map((x, k) => (k === i ? n : x)) });
            return g.numeric ? <Numeric key={g.id} value={g.numeric} onChange={(numeric) => setGap({ ...g, numeric })} /> : <Words key={g.id} label={`Gap ${g.id}`} value={g.accepted ?? []} onChange={(accepted) => setGap({ ...g, accepted })} />;
          })}
          <Switch label="Show words to choose from" checked={Boolean(q.word_bank)} onChange={(word_bank) => set({ word_bank })} />
          {q.word_bank && <Words hint="Separate them with a semicolon." label="Wrong words to mix in" value={q.distractors ?? []} onChange={(distractors) => set({ distractors })} />}
        </>
      );
    case 'short_answer':
      if (q.accepted) return <Words label="Accepted answers" value={q.accepted} onChange={(accepted) => set({ accepted })} />;
      if (q.numeric) return <Numeric value={q.numeric} onChange={(numeric) => set({ numeric })} />;
      if (q.list)
        return (
          <>
            <Rows label="Right answers (one per line, other spellings after a semicolon)" list={q.list.items} onChange={(items) => set({ list: { ...q.list!, items } })} blank={() => ['']}>
              {(item, setItem) => <input className="field" aria-label="Right answer" value={item.join('; ')} onChange={(e) => setItem(split(e.target.value))} />}
            </Rows>
            <Field label="How many are asked for"><NumberInput value={q.list.required} onChange={(required) => set({ list: { ...q.list!, required } })} /></Field>
          </>
        );
      return (
        <>
          <Area label="Model answer" value={q.model_answer ?? ''} onChange={(model_answer) => set({ model_answer })} />
          <KeyPoints list={q.key_points ?? []} onChange={(key_points) => set({ key_points })} />
        </>
      );
    case 'long_answer':
      return (
        <>
          <Area label="Model answer" value={q.model_answer} onChange={(model_answer) => set({ model_answer })} />
          <KeyPoints list={q.key_points} onChange={(key_points) => set({ key_points })} />
        </>
      );
    case 'image_label':
      if (!q.image.file) return <Button onClick={choose}><ImagePlus size={18} aria-hidden /> Choose a picture</Button>;
      return (
        <>
          <Button onClick={choose}><ImagePlus size={18} aria-hidden /> Change picture</Button>
          <ImageEditor imageId={row.imageId} blob={picture} image={q.image} targets={q.targets} onImage={(image) => set({ image })} onTargets={(targets) => set({ targets })} />
          <fieldset>
            <legend className="font-semibold">Ways to answer</legend>
            {LABEL_MODES.map((m) => (
              <Switch key={m} label={{ type: 'Type names', word_bank: 'Pick names from a list', click: 'Click the right spot' }[m]} checked={q.modes.includes(m)} onChange={(on) => set({ modes: on ? [...q.modes, m] : q.modes.filter((x) => x !== m) })} />
            ))}
          </fieldset>
          <Words hint="Separate them with a semicolon." label="Wrong names to mix in" value={q.distractors ?? []} onChange={(distractors) => set({ distractors })} />
        </>
      );
  }
}
