import { createContext, useContext, useMemo, useState, type KeyboardEvent } from 'react';
import { Check, X } from 'lucide-react';
import type { Components } from 'react-markdown';
import type { Answer, QuestionRow } from '../../db';
import { GAP_PATTERN, type FillGaps, type ImageLabel, type LabelMode, type MultipleChoice, type Question, type ShortAnswer } from '../../format/types';
import { isWritten } from '../../format/types';
import { expectedText, type Checked, type Part } from '../../services/scoring/score';
import { Segmented } from '../ui';
import { Markdown } from '../ui/Markdown';
import { ImageStage, Marker, pct, type Tone } from './ImageStage';

export interface QuestionViewProps {
  row: QuestionRow;
  answer: Answer;
  onChange: (a: Answer) => void;
  /** Set once the answer is checked: inputs lock and the solution shows. */
  checked?: Checked;
  locked?: boolean;
  /** Keeps the order of shuffled options the same while this question is on screen. */
  seed: string;
  allowModeChange?: boolean;
}

export function shuffled<T>(list: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const next = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x6d2b79f5;
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const TONE_TEXT = { right: 'border-good bg-good-soft text-good', near: 'border-near bg-near-soft text-near', wrong: 'border-wrong bg-wrong-soft text-wrong' };

/** Enter moves to the next field; on the last one it reaches the page, which checks the answer. */
function enterMoves(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter' || e.metaKey || e.ctrlKey) return;
  const all = [...document.querySelectorAll<HTMLInputElement>('input[data-answer]:not(:disabled)')];
  const next = all[all.indexOf(e.currentTarget) + 1];
  if (next) {
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  }
}
const plainText = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false } as const;

export function QuestionView(p: QuestionViewProps) {
  const q = p.row.data;
  return (
    <div className="space-y-5">
      <Markdown text={q.prompt} className="text-xl leading-snug font-semibold" />
      {q.image && q.type !== 'image_label' && <ImageStage imageId={p.row.imageId} image={q.image} />}
      {q.type === 'multiple_choice' && <Choices {...p} q={q} />}
      {q.type === 'fill_gaps' && <Gaps {...p} q={q} />}
      {q.type === 'image_label' && <Labels {...p} q={q} />}
      {q.type === 'short_answer' && !isWritten(q) && (q.list ? <ListEntries {...p} q={q} /> : <Short {...p} q={q} />)}
      {isWritten(q) && (
        <textarea
          aria-label="Your answer"
          className={`field text-lg disabled:opacity-100 ${p.locked ? 'field-sizing-content resize-none' : 'min-h-40'}`}
          rows={p.locked ? 2 : (q as Question).type === 'long_answer' ? 9 : 4}
          placeholder={p.locked ? 'No answer' : 'Write as you would in the exam.'}
          value={p.answer.text ?? ''}
          disabled={p.locked}
          onChange={(e) => p.onChange({ ...p.answer, text: e.target.value })}
        />
      )}
    </div>
  );
}

/** The options as this student sees them: indexes into the deck's order. */
export const optionOrder = (q: MultipleChoice, seed: string): number[] => (q.shuffle === false ? q.options.map((_, i) => i) : shuffled(q.options.map((_, i) => i), seed));

function Choices({ q, answer, onChange, locked, checked, seed }: QuestionViewProps & { q: MultipleChoice }) {
  const order = useMemo(() => optionOrder(q, seed), [q, seed]);
  const many = q.options.filter((o) => o.correct).length > 1;
  const picked = answer.choices ?? [];
  const toggle = (i: number) => onChange({ ...answer, choices: many ? (picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]) : [i] });
  return (
    <fieldset className="space-y-2" disabled={locked}>
      <legend className="mb-2 text-muted">{many ? 'More than one answer is right. Wrong picks cost points.' : 'One answer is right.'}</legend>
      {order.map((i, n) => {
        const o = q.options[i];
        const on = picked.includes(i);
        const tone = !checked ? (on ? 'border-pen bg-pen-soft' : 'border-line bg-paper hover:border-muted') : o.correct ? 'border-good bg-good-soft' : on ? 'border-wrong bg-wrong-soft' : 'border-line bg-paper';
        return (
          <label key={i} className={`flex items-start gap-3 rounded-lg border px-4 py-3 has-focus-visible:outline-2 has-focus-visible:outline-pen ${tone}`}>
            <input type={many ? 'checkbox' : 'radio'} name={`mc-${seed}`} data-choice={n + 1} className="mt-1 size-4.5 shrink-0 accent-(--pen)" checked={on} onChange={() => toggle(i)} />
            <span className="min-w-0 flex-1">
              <Markdown inline text={o.text} />
              {checked && o.why && <span className="mt-1 block text-sm text-muted"><Markdown inline text={o.why} /></span>}
            </span>
            {checked && o.correct && <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-good"><Check size={18} aria-hidden /> Right</span>}
            {checked && on && !o.correct && <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-wrong"><X size={18} aria-hidden /> Wrong</span>}
          </label>
        );
      })}
    </fieldset>
  );
}

function Solution({ part }: { part: Part }) {
  if (part.verdict === 'right' || !part.expected) return null;
  return <span className="font-semibold text-good">{part.expected}</span>;
}

const GapContext = createContext<{
  q: FillGaps;
  texts: Record<string, string>;
  set: (id: string, v: string) => void;
  active: string | null;
  activate: (id: string) => void;
  locked?: boolean;
  parts?: Map<string, Part>;
} | null>(null);

function GapInput({ id }: { id: string }) {
  const c = useContext(GapContext)!;
  const gap = c.q.gaps.find((g) => g.id === id);
  if (!gap) return null;
  const n = c.q.gaps.indexOf(gap) + 1;
  const part = c.parts?.get(id);
  const value = c.texts[id] ?? '';
  const longest = Math.max(...c.q.gaps.map((g) => expectedText(g).length), 6);
  const width = `${Math.min(24, longest + 4)}ch`;
  const tone = part ? TONE_TEXT[part.verdict] : c.active === id ? 'border-pen bg-pen-soft' : 'border-muted bg-paper';
  const box = `inline-block h-9 max-w-full rounded-md border px-2 align-middle leading-normal disabled:opacity-100 ${tone}`;
  return (
    <span className="mx-1 inline-flex max-w-full flex-wrap items-center gap-1.5 align-middle">
      {c.q.word_bank ? (
        <button type="button" aria-label={`Gap ${n}: ${value || 'empty'}`} disabled={c.locked} className={box} style={{ minWidth: width }} onClick={() => (value ? c.set(id, '') : c.activate(id))}>{value || '\u00a0'}</button>
      ) : (
        <input {...plainText} data-answer aria-label={`Gap ${n}`} disabled={c.locked} className={box} style={{ width }} value={value} onChange={(e) => c.set(id, e.target.value)} onKeyDown={enterMoves} />
      )}
      {gap.numeric?.unit && !c.q.text.split(`{{${id}}}`)[1]?.trimStart().startsWith(gap.numeric.unit) && <span className="text-muted">({gap.numeric.unit})</span>}
      {part && <Solution part={part} />}
    </span>
  );
}

// Defined once: a new component per render would make the fields lose focus while typing.
const gapComponents: Components = {
  code: ({ children }) => {
    const t = String(children);
    return t.startsWith('gap:') ? <GapInput id={t.slice(4)} /> : <code>{children}</code>;
  },
};

function Bank({ words, used, onPick, disabled }: { words: string[]; used: string[]; onPick: (w: string) => void; disabled?: boolean }) {
  const left = [...used];
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Words to choose from">
      {words.map((w, i) => {
        const at = left.indexOf(w);
        if (at >= 0) left.splice(at, 1);
        return (
          <button key={i} type="button" disabled={disabled || at >= 0} onClick={() => onPick(w)} className="min-h-10 rounded-full border border-line bg-paper px-4 font-semibold hover:border-pen disabled:opacity-35">
            {w}
          </button>
        );
      })}
    </div>
  );
}

function Gaps({ q, answer, onChange, locked, checked, seed }: QuestionViewProps & { q: FillGaps }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const texts = answer.texts ?? {};
  const active = q.word_bank && !locked ? (chosen && !texts[chosen] ? chosen : (q.gaps.find((g) => !texts[g.id])?.id ?? null)) : null;
  const set = (id: string, v: string) => onChange({ ...answer, texts: { ...texts, [id]: v } });
  const words = useMemo(() => shuffled([...q.gaps.map(expectedText), ...(q.distractors ?? [])], `${seed}w`), [q, seed]);
  const text = useMemo(() => q.text.replace(GAP_PATTERN, (_, id) => `\`gap:${id}\``), [q.text]);
  return (
    <GapContext.Provider value={{ q, texts, set, active, activate: setChosen, locked, parts: checked && new Map(checked.parts.map((x) => [x.id, x])) }}>
      <Markdown text={text} components={gapComponents} className="gaps text-lg" />
      {q.word_bank && !checked && <Bank words={words} used={Object.values(texts)} disabled={locked || !active} onPick={(w) => active && (set(active, w), setChosen(null))} />}
    </GapContext.Provider>
  );
}

function Short({ q, answer, onChange, locked, checked }: QuestionViewProps & { q: ShortAnswer }) {
  const part = checked?.parts[0];
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <input
          {...plainText}
          data-answer
          aria-label="Your answer"
          inputMode={q.numeric ? 'text' : undefined}
          className={`field max-w-md text-lg disabled:opacity-100 ${part ? TONE_TEXT[part.verdict] : ''}`}
          value={answer.text ?? ''}
          disabled={locked}
          onChange={(e) => onChange({ ...answer, text: e.target.value })}
          onKeyDown={enterMoves}
        />
        {q.numeric?.unit && <span className="text-lg text-muted">{q.numeric.unit}</span>}
      </div>
      {part && part.verdict !== 'right' && <p>Answer: <Solution part={part} /></p>}
      {checked && (q.accepted?.length ?? 0) > 1 && <p className="text-sm text-muted">Also accepted: {q.accepted!.slice(1).join(', ')}</p>}
    </div>
  );
}

function ListEntries({ q, answer, onChange, locked, checked }: QuestionViewProps & { q: ShortAnswer }) {
  const n = q.list!.required;
  const entries = Array.from({ length: n }, (_, i) => answer.entries?.[i] ?? '');
  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {entries.map((v, i) => {
          const part = checked?.parts[i];
          return (
            <li key={i} className="flex items-center gap-3">
              <span className="w-5 text-right text-muted">{i + 1}.</span>
              <input {...plainText} data-answer aria-label={`Answer ${i + 1}`} disabled={locked} className={`field max-w-md text-lg disabled:opacity-100 ${part ? TONE_TEXT[part.verdict] : ''}`} value={v} onKeyDown={enterMoves} onChange={(e) => onChange({ ...answer, entries: entries.map((x, k) => (k === i ? e.target.value : x)) })} />
              {part?.verdict === 'near' && <Solution part={part} />}
            </li>
          );
        })}
      </ol>
      {checked && <p>Right answers: <span className="font-semibold text-good">{q.list!.items.map((i) => i[0]).join(', ')}</span></p>}
    </div>
  );
}

const MODE_LABELS: Record<LabelMode, string> = { type: 'Type names', word_bank: 'Pick names', click: 'Click the spot' };

function Labels({ q, row, answer, onChange, locked, checked, seed, allowModeChange }: QuestionViewProps & { q: ImageLabel }) {
  const mode = answer.mode ?? q.modes[0];
  const [chosen, setChosen] = useState<string | null>(null);
  const texts = answer.texts ?? {};
  const points = answer.points ?? {};
  const parts = checked && new Map(checked.parts.map((p) => [p.id, p]));
  const clickOrder = useMemo(() => shuffled(q.targets, `${seed}c`), [q, seed]);
  const words = useMemo(() => shuffled([...q.targets.map((t) => t.accepted[0]), ...(q.distractors ?? [])], `${seed}w`), [q, seed]);
  const list = mode === 'click' ? clickOrder : q.targets;
  const filled = (id: string) => (mode === 'click' ? Boolean(points[id]) : Boolean(texts[id]));
  const active = locked || mode === 'type' ? null : chosen && q.targets.some((t) => t.id === chosen) ? chosen : (list.find((t) => !filled(t.id))?.id ?? null);
  const setText = (id: string, v: string) => onChange({ ...answer, mode, texts: { ...texts, [id]: v } });
  const tone = (id: string): Tone => parts?.get(id)?.verdict ?? 'pen';

  return (
    <div className="space-y-4">
      {allowModeChange && !locked && q.modes.length > 1 && (
        <Segmented label="How to answer" value={mode} options={q.modes.map((m) => ({ value: m, label: MODE_LABELS[m] }))} onChange={(m) => (setChosen(null), onChange({ aspect: answer.aspect, mode: m }))} />
      )}
      {mode === 'click' && !checked && (
        <p className="text-lg" aria-live="polite">
          {active ? <>Click on: <strong className="rounded bg-mark px-1.5 text-[#18202f]">{q.targets.find((t) => t.id === active)!.accepted[0]}</strong></> : 'All placed. Pick a name below to move it.'}
        </p>
      )}
      <ImageStage
        imageId={row.imageId}
        image={q.image}
        onAspect={(a) => answer.aspect !== a && !locked && onChange({ ...answer, mode, aspect: a })}
        onPoint={mode === 'click' && active && !locked ? (p) => (onChange({ ...answer, mode, points: { ...points, [active]: p } }), setChosen(null)) : undefined}
      >
        {checked && mode === 'click' && <Areas q={q} aspect={answer.aspect ?? 1} />}
        {mode === 'click'
          ? list.map((t, i) => points[t.id] && <Marker key={t.id} x={points[t.id][0]} y={points[t.id][1]} label={String(i + 1)} tone={tone(t.id)} active={t.id === active} />)
          : list.map((t, i) => <Marker key={t.id} x={t.x} y={t.y} label={String(i + 1)} tone={tone(t.id)} active={t.id === active} />)}
      </ImageStage>
      <ol className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {list.map((t, i) => {
          const part = parts?.get(t.id);
          const box = `min-h-10 min-w-0 flex-1 rounded-lg border px-3 py-1.5 text-left disabled:opacity-100 ${part ? TONE_TEXT[part.verdict] : t.id === active ? 'border-pen bg-pen-soft' : 'border-line bg-paper'}`;
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-2">
              <span className="w-6 text-right font-bold">{i + 1}</span>
              {mode === 'type' && <input {...plainText} data-answer aria-label={`Name of part ${i + 1}`} disabled={locked} className={box} value={texts[t.id] ?? ''} onKeyDown={enterMoves} onChange={(e) => setText(t.id, e.target.value)} />}
              {mode === 'word_bank' && <button type="button" disabled={locked} aria-label={`Part ${i + 1}: ${texts[t.id] || 'empty'}`} className={box} onClick={() => (texts[t.id] ? setText(t.id, '') : setChosen(t.id))}>{texts[t.id] || '\u00a0'}</button>}
              {mode === 'click' && <button type="button" disabled={locked} className={box} onClick={() => setChosen(t.id)}>{t.accepted[0]}{part && !points[t.id] ? ' (not placed)' : ''}</button>}
              {part && mode !== 'click' && <Solution part={part} />}
            </li>
          );
        })}
      </ol>
      {mode === 'word_bank' && !checked && <Bank words={words} used={Object.values(texts)} disabled={locked || !active} onPick={(w) => active && (setText(active, w), setChosen(null))} />}
    </div>
  );
}

export function Areas({ q, aspect }: { q: ImageLabel; aspect: number }) {
  return (
    <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
      {q.targets.map((t) =>
        t.polygon ? (
          <polygon key={t.id} points={t.polygon.map((p) => p.join(',')).join(' ')} fill="#14743f33" stroke="#14743f" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ) : (
          <ellipse key={t.id} cx={t.x} cy={t.y} rx={t.radius ?? 0.05} ry={(t.radius ?? 0.05) * aspect} fill="#14743f33" stroke="#14743f" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        )
      )}
    </svg>
  );
}
export { pct };
