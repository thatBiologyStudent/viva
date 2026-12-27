import { useEffect, useState, type ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { db, type QuestionRow } from '../../db';
import { deleteQuestion, saveQuestion } from '../../db/library';
import { gapIds, LABEL_MODES, TYPE_LABELS, type ChoiceOption, type Gap, type KeyPoint, type NumericAnswer, type Question } from '../../format/types';
import { validateQuestion } from '../../format/validate';
import { Button, Confirm, Field, IconButton, Segmented, Switch, toast } from '../ui';
import { Page } from '../ui/Page';
import { ImageEditor } from './ImageEditor';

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

function Form({ row }: { row: QuestionRow }) {
  const [q, setQ] = useState<Question>(row.data);
  const [problems, setProblems] = useState<string[]>([]);
  const [removing, setRemoving] = useState(false);
  const changed = JSON.stringify(q) !== JSON.stringify(row.data);
  const set = (patch: Partial<Question>) => setQ({ ...q, ...patch } as Question);
  const leave = () => (history.length > 1 ? history.back() : (location.hash = '#/'));
  const save = async () => {
    const next = tidy(q);
    const issues = validateQuestion(next);
    setProblems(issues.map((i) => i.message));
    if (issues.length) return;
    await saveQuestion(row.id, next);
    toast('Saved');
    leave();
  };
  return (
    <Page
      narrow
      title={`Edit: ${TYPE_LABELS[q.type].toLowerCase()}`}
      back={['deck', row.deckId]}
      footer={
        <>
          {problems.length > 0 && <div role="alert" className="mr-auto max-w-md text-sm text-wrong">{problems.join(' ')}</div>}
          <Button onClick={leave}>Cancel</Button>
          <Button kind="primary" disabled={!changed} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <div className="space-y-6">
        <Area label="Question" value={q.prompt} onChange={(prompt) => set({ prompt })} />
        <Body q={q} row={row} set={set} />
        {q.type !== 'image_label' && q.image && <ImageEditor imageId={row.imageId} image={q.image} onImage={(image) => set({ image })} />}
        <Area label="Explanation" hint="Shown after answering." value={q.explanation ?? ''} onChange={(v) => set({ explanation: v || undefined })} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Topic"><input className="field" value={q.topic ?? ''} onChange={(e) => set({ topic: e.target.value || undefined })} /></Field>
          <Field label="Points"><NumberInput value={q.points} onChange={(points) => set({ points })} /></Field>
          <div>
            <span className="mb-1 block font-semibold">Importance</span>
            <Segmented label="Importance" value={String(q.importance)} options={['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v }))} onChange={(v) => set({ importance: Number(v) })} />
          </div>
        </div>
        <Button kind="danger" onClick={() => setRemoving(true)}><Trash2 size={18} aria-hidden /> Delete question</Button>
      </div>
      {removing && <Confirm danger title="Delete this question?" action="Delete" onClose={() => setRemoving(false)} onConfirm={() => void deleteQuestion(row.id).then(leave)}>Your answers to it are removed too. It comes back if you import the file again.</Confirm>}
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
  return <Field label={label} hint={hint ?? 'Separate several with a semicolon.'}><input className="field" value={value.join('; ')} onChange={(e) => onChange(split(e.target.value))} /></Field>;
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

function Body({ q, row, set }: { q: Question; row: QuestionRow; set: (p: Partial<Question>) => void }) {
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
    case 'fill_gaps': {
      const text = (v: string) => {
        // Answers of a gap whose marker is gone are kept until saving, in case it is only being retyped.
        const added = [...new Set(gapIds(v))].filter((id) => !q.gaps.some((g) => g.id === id));
        set({ text: v, gaps: [...q.gaps, ...added.map((id): Gap => ({ id, accepted: [''] }))] });
      };
      return (
        <>
          <Area label="Text" hint="Write {{1}}, {{2}} and so on where a gap goes." value={q.text} onChange={text} />
          {q.gaps.map((g, i) => {
            if (!gapIds(q.text).includes(g.id)) return null;
            const setGap = (n: Gap) => set({ gaps: q.gaps.map((x, k) => (k === i ? n : x)) });
            return g.numeric ? <Numeric key={g.id} value={g.numeric} onChange={(numeric) => setGap({ ...g, numeric })} /> : <Words key={g.id} label={`Gap ${g.id}`} value={g.accepted ?? []} onChange={(accepted) => setGap({ ...g, accepted })} />;
          })}
          <Switch label="Show words to choose from" checked={Boolean(q.word_bank)} onChange={(word_bank) => set({ word_bank })} />
          {q.word_bank && <Words label="Wrong words to mix in" value={q.distractors ?? []} onChange={(distractors) => set({ distractors })} />}
        </>
      );
    }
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
      return (
        <>
          <ImageEditor imageId={row.imageId} image={q.image} targets={q.targets} onImage={(image) => set({ image })} onTargets={(targets) => set({ targets })} />
          <fieldset>
            <legend className="font-semibold">Ways to answer</legend>
            {LABEL_MODES.map((m) => (
              <Switch key={m} label={{ type: 'Type names', word_bank: 'Pick names from a list', click: 'Click the right spot' }[m]} checked={q.modes.includes(m)} onChange={(on) => set({ modes: on ? [...q.modes, m] : q.modes.filter((x) => x !== m) })} />
            ))}
          </fieldset>
          <Words label="Wrong names to mix in" value={q.distractors ?? []} onChange={(distractors) => set({ distractors })} />
        </>
      );
  }
}
