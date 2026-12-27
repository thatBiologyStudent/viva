import { useEffect, useId, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';

type Kind = 'primary' | 'plain' | 'quiet' | 'danger';
const KINDS: Record<Kind, string> = {
  primary: 'bg-action text-on-action border-transparent hover:bg-action-hover',
  plain: 'bg-paper text-ink border-line hover:bg-raised [&_svg]:text-pen',
  quiet: 'bg-transparent text-muted border-transparent hover:text-ink hover:bg-raised',
  danger: 'bg-paper text-wrong border-line hover:border-wrong',
};

export function Button({ kind = 'plain', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind }) {
  return (
    <button
      type="button"
      {...p}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 py-2 font-semibold whitespace-nowrap transition-colors disabled:opacity-45 ${KINDS[kind]} ${className}`}
    />
  );
}

export function IconButton({ label, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...p}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-ink disabled:opacity-40 ${className}`}
    />
  );
}

export function Dialog({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`m-auto max-h-[90dvh] w-[calc(100vw-24px)] rounded-2xl border border-line bg-paper p-0 text-ink backdrop:bg-black/60 ${wide ? 'max-w-2xl' : 'max-w-lg'}`}
    >
      <header className="flex items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-5">
        <h2 id={id} className="text-lg">{title}</h2>
        <IconButton label="Close" onClick={onClose}><X size={20} /></IconButton>
      </header>
      {/* No flexbox here: Safari's engine then keeps the first height when the content grows. */}
      <div className="max-h-[calc(90dvh-9rem)] overflow-y-auto p-5">{children}</div>
      {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
    </dialog>
  );
}

export function Confirm({ title, children, action, onConfirm, onClose, danger }: { title: string; children: ReactNode; action: string; onConfirm: () => void; onClose: () => void; danger?: boolean }) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind={danger ? 'danger' : 'primary'} onClick={() => (onConfirm(), onClose())}>{action}</Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-lg border border-line bg-side p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`min-h-9 flex-1 rounded-md px-3 text-sm font-semibold whitespace-nowrap ${o.value === value ? 'bg-pen-soft text-pen' : 'text-muted hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`flex min-h-11 items-start justify-between gap-4 py-1.5 ${disabled ? 'opacity-50' : ''}`}>
      <span>
        <span className="font-semibold">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="toggle mt-0.5 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Known, in progress, new. */
export function Progress({ solid, learning, total }: { solid: number; learning: number; total: number }) {
  const pct = (n: number) => `${total ? (n / total) * 100 : 0}%`;
  return (
    <div role="img" aria-label={`${solid} of ${total} good enough, ${learning} not yet`} className="flex h-2 overflow-hidden rounded-full bg-line">
      <div className="bg-good" style={{ width: pct(solid) }} />
      <div className="bg-learn" style={{ width: pct(learning) }} />
    </div>
  );
}

/** Explains the colours of `Progress`. */
export function Legend({ solid, learning, fresh }: { solid: number; learning: number; fresh: number }) {
  return (
    <p className="flex flex-wrap gap-x-4 text-sm text-muted">
      {([['bg-good', solid, 'good enough'], ['bg-learn', learning, 'not good enough yet'], ['bg-line', fresh, 'not started']] as const).map(([colour, n, text]) => (
        <span key={text} className="inline-flex items-center gap-1.5"><span className={`size-2.5 rounded-full ${colour}`} aria-hidden />{n} {text}</span>
      ))}
    </p>
  );
}

const LIKELY = ['', 'Unlikely in the exam', 'Less likely in the exam', 'Possible in the exam', 'Likely in the exam', 'Very likely in the exam'];

/** How likely the exam is to ask this, drawn as highlighter strokes. */
export function Importance({ value, reason, text }: { value: number; reason?: string; text?: boolean }) {
  const strokes = (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={LIKELY[value]} title={`${LIKELY[value]}${reason ? `: ${reason}` : ''}`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`h-3.5 w-1.5 -skew-x-12 rounded-[1px] ${i <= value ? 'bg-mark' : 'bg-line'}`} />
      ))}
    </span>
  );
  return text ? <span className="inline-flex items-center gap-2">{strokes}<span aria-hidden>{LIKELY[value]}</span></span> : strokes;
}

let toastText = '';
let toastTimer: ReturnType<typeof setTimeout>;
const toastSubs = new Set<() => void>();
export function toast(text: string) {
  toastText = text;
  toastSubs.forEach((f) => f());
  clearTimeout(toastTimer);
  if (text) toastTimer = setTimeout(() => toast(''), 4500);
}
export function Toaster() {
  const text = useSyncExternalStore((f) => (toastSubs.add(f), () => toastSubs.delete(f)), () => toastText);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+20px)] z-50 flex justify-center px-4">
      {text && <div className="rounded-lg bg-ink px-4 py-2.5 text-bg shadow-lg">{text}</div>}
    </div>
  );
}

/** Text field that saves when it is left, so typing does not fight with live data. */
export function LazyInput({ value, onSave, soon, ...p }: { value: string; onSave: (v: string) => void; /** Also save when typing pauses. */ soon?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const latest = useRef(onSave);
  latest.current = onSave;
  useEffect(() => {
    if (!soon || text === value) return;
    const t = setTimeout(() => latest.current(text), 700);
    return () => clearTimeout(t);
  }, [soon, text, value]);
  return <input {...p} className={`field ${p.className ?? ''}`} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text !== value && onSave(text)} />;
}

export const percent = (score: number) => `${Math.round(score * 100)} %`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
