import { useRef, useState, type PointerEvent } from 'react';
import { EyeOff, MapPin, Trash2 } from 'lucide-react';
import type { ImageLabel, LabelTarget, Mask, QuestionImage } from '../../format/types';
import { ImageStage, pct, relative } from '../questions/ImageStage';
import { Areas } from '../questions/QuestionView';
import { Button, Field, IconButton } from '../ui';

const clamp = (v: number, max = 1) => Math.round(Math.min(max, Math.max(0, v)) * 10000) / 10000;

/** Move markers, areas and masks by dragging. Arrow keys work too, for whatever is selected. */
export function ImageEditor({ imageId, blob, image, targets, onImage, onTargets }: {
  imageId?: string;
  /** A picture that is not stored yet. */
  blob?: Blob;
  image: QuestionImage;
  targets?: LabelTarget[];
  onImage: (i: QuestionImage) => void;
  onTargets?: (t: LabelTarget[]) => void;
}) {
  const [aspect, setAspect] = useState(1);
  const [selected, setSelected] = useState<{ kind: 'target' | 'mask'; index: number } | null>(null);
  const drag = useRef<{ part: 'move' | 'size' | number; at: [number, number]; mask?: Mask; target?: LabelTarget } | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const masks = image.masks ?? [];
  const setMask = (i: number, m: Mask) => onImage({ ...image, masks: masks.map((x, k) => (k === i ? m : x)) });
  const setTarget = (i: number, t: LabelTarget) => onTargets?.(targets!.map((x, k) => (k === i ? t : x)));

  const shift = (t: LabelTarget, dx: number, dy: number): LabelTarget => ({
    ...t,
    x: clamp(t.x + dx),
    y: clamp(t.y + dy),
    ...(t.polygon && { polygon: t.polygon.map(([a, b]): [number, number] => [clamp(a + dx), clamp(b + dy)]) }),
  });
  const begin = (e: PointerEvent, kind: 'target' | 'mask', index: number, part: 'move' | 'size' | number) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected({ kind, index });
    drag.current = { part, at: relative(e, layer.current!), mask: masks[index], target: targets?.[index] };
  };
  const during = (e: PointerEvent, kind: 'target' | 'mask', index: number) => {
    const d = drag.current;
    if (!d) return;
    const p = relative(e, layer.current!);
    const [dx, dy] = [p[0] - d.at[0], p[1] - d.at[1]];
    if (kind === 'mask') {
      const m = d.mask!;
      setMask(index, d.part === 'size' ? { ...m, w: clamp(Math.max(0.01, m.w + dx), 1 - m.x), h: clamp(Math.max(0.01, m.h + dy), 1 - m.y) } : { ...m, x: clamp(m.x + dx, 1 - m.w), y: clamp(m.y + dy, 1 - m.h) });
    } else {
      const t = d.target!;
      if (typeof d.part === 'number') setTarget(index, { ...t, polygon: t.polygon!.map((c, k) => (k === d.part ? [clamp(p[0]), clamp(p[1])] : c)) });
      else if (d.part === 'size') setTarget(index, { ...t, radius: Math.max(0.01, clamp(Math.hypot(p[0] - t.x, (p[1] - t.y) / aspect), 0.5)) });
      else setTarget(index, shift(t, dx, dy));
    }
  };
  const handlers = (kind: 'target' | 'mask', index: number, part: 'move' | 'size' | number) => ({
    onPointerDown: (e: PointerEvent) => begin(e, kind, index, part),
    onPointerMove: (e: PointerEvent) => during(e, kind, index),
    onPointerUp: () => void (drag.current = null),
    onPointerCancel: () => void (drag.current = null),
  });
  const nudge = (e: React.KeyboardEvent, kind: 'target' | 'mask', i: number) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]?.map((v) => v * (e.shiftKey ? 0.02 : 0.004));
    if (!d) return;
    e.preventDefault();
    if (kind === 'mask') setMask(i, { ...masks[i], x: clamp(masks[i].x + d[0], 1 - masks[i].w), y: clamp(masks[i].y + d[1], 1 - masks[i].h) });
    else setTarget(i, shift(targets![i], d[0], d[1]));
  };
  const handle = 'absolute size-5 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-white bg-[#14743f] shadow';
  const current = selected?.kind === 'target' ? targets?.[selected.index] : undefined;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{targets ? 'Drag markers and grey covers into place.' : 'Cover printed text that gives the answer away.'} Drag the round handles to change a size.</p>
      <ImageStage imageId={imageId} blob={blob} image={image} maskStyle="none" onAspect={setAspect}>
        <div ref={layer} className="absolute inset-0">
          {targets && <Areas q={{ targets } as ImageLabel} aspect={aspect} />}
          {masks.map((m, i) => (
            <div key={`m${i}`} tabIndex={0} role="button" aria-label={`Cover ${i + 1}`} onKeyDown={(e) => nudge(e, 'mask', i)} {...handlers('mask', i, 'move')}
              className={`absolute cursor-move touch-none rounded-sm bg-[#8b95a8]/75 ${selected?.kind === 'mask' && selected.index === i ? 'ring-2 ring-[#2446c8]' : ''}`} style={{ left: pct(m.x), top: pct(m.y), width: pct(m.w), height: pct(m.h) }}>
              <span {...handlers('mask', i, 'size')} className={`${handle} top-full left-full cursor-nwse-resize bg-[#2446c8]`} />
            </div>
          ))}
          {targets?.map((t, i) => (
            <span key={t.id} tabIndex={0} role="button" aria-label={`Marker ${i + 1}: ${t.accepted[0] ?? ''}`} onKeyDown={(e) => nudge(e, 'target', i)} {...handlers('target', i, 'move')}
              className={`absolute flex size-8 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none items-center justify-center rounded-full border-2 border-white bg-[#2446c8] text-sm font-bold text-white shadow ${selected?.kind === 'target' && selected.index === i ? 'ring-4 ring-[#ffe14d]' : ''}`} style={{ left: pct(t.x), top: pct(t.y) }}>
              {i + 1}
            </span>
          ))}
          {current && (current.polygon
            ? current.polygon.map((c, k) => <span key={k} {...handlers('target', selected!.index, k)} className={`${handle} cursor-move`} style={{ left: pct(c[0]), top: pct(c[1]) }} />)
            : <span {...handlers('target', selected!.index, 'size')} className={`${handle} cursor-ew-resize`} style={{ left: pct(clamp(current.x + (current.radius ?? 0.05))), top: pct(current.y) }} />)}
        </div>
      </ImageStage>
      <div className="flex flex-wrap gap-2">
        {onTargets && (
          <Button onClick={() => {
            const ids = new Set(targets!.map((t) => t.id));
            let n = targets!.length + 1;
            while (ids.has(`part-${n}`)) n++;
            onTargets([...targets!, { id: `part-${n}`, x: 0.5, y: 0.5, accepted: [''], radius: 0.05 }]);
            setSelected({ kind: 'target', index: targets!.length });
          }}><MapPin size={18} aria-hidden /> Add marker</Button>
        )}
        <Button onClick={() => (onImage({ ...image, masks: [...masks, { x: 0.4, y: 0.45, w: 0.2, h: 0.06 }] }), setSelected({ kind: 'mask', index: masks.length }))}><EyeOff size={18} aria-hidden /> Cover a label</Button>
        {selected?.kind === 'mask' && masks[selected.index] && (
          <Button kind="danger" onClick={() => (onImage({ ...image, masks: masks.filter((_, k) => k !== selected.index) }), setSelected(null))}><Trash2 size={18} aria-hidden /> Remove cover</Button>
        )}
      </div>
      {targets && targets.length > 0 && (
        <Field label="Names" hint="Separate other accepted names with a semicolon. The first one is shown as the answer.">
          <div className="space-y-2">
            {targets.map((t, i) => (
              <div key={t.id} className="flex items-center gap-2">
                <span className="w-6 text-right font-bold">{i + 1}</span>
                <input className="field" aria-label={`Names for marker ${i + 1}`} value={t.accepted.join('; ')} onFocus={() => setSelected({ kind: 'target', index: i })} onChange={(e) => setTarget(i, { ...t, accepted: e.target.value.split(/; ?/) })} />
                <IconButton label={`Remove marker ${i + 1}`} disabled={targets.length === 1} onClick={() => (onTargets?.(targets.filter((_, k) => k !== i)), setSelected(null))}><Trash2 size={18} /></IconButton>
              </div>
            ))}
          </div>
        </Field>
      )}
    </div>
  );
}
