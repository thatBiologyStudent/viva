import { useEffect, useState, type PointerEvent, type ReactNode } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db';
import type { QuestionImage } from '../../format/types';
import { IconButton } from '../ui';

export function useImage(id?: string, unsaved?: Blob): string | null | undefined {
  const row = useLiveQuery(async () => (id ? ((await db.mediaBlobs.get(id)) ?? null) : null), [id]);
  const blob = unsaved ?? row?.blob;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return setUrl(undefined);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return row === null && !unsaved ? null : url;
}

export const pct = (v: number) => `${v * 100}%`;

/** Position inside an element, as fractions of its size. */
export function relative(e: PointerEvent, el: Element): [number, number] {
  const r = el.getBoundingClientRect();
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
}

export function ImageStage({ imageId, blob, image, children, onPoint, onAspect, maskStyle = 'solid' }: {
  imageId?: string;
  /** A picture that is not stored yet. */
  blob?: Blob;
  image: QuestionImage;
  children?: ReactNode;
  onPoint?: (p: [number, number]) => void;
  onAspect?: (a: number) => void;
  maskStyle?: 'solid' | 'none';
}) {
  const url = useImage(imageId, blob);
  const [zoom, setZoom] = useState(false);
  if (url === null) return <p className="rounded-lg bg-wrong-soft p-4 text-wrong">The image is not on this device. Sync again, or import the file again.</p>;
  return (
    <div className="relative">
      <div className="overflow-auto rounded-lg border border-line bg-white" style={{ maxHeight: zoom ? '75dvh' : undefined }}>
        <div className="relative mx-auto select-none" style={{ width: zoom ? '220%' : 'fit-content', maxWidth: zoom ? 'none' : '100%' }}>
          {url && (
            <img
              src={url}
              alt={image.alt ?? ''}
              draggable={false}
              onLoad={(e) => onAspect?.(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
              className={`block ${zoom ? 'w-full' : 'max-h-[60dvh] max-w-full'}`}
            />
          )}
          {maskStyle === 'solid' && image.masks?.map((m, i) => (
            <div key={i} className="absolute rounded-sm bg-[#c9d0dd]" style={{ left: pct(m.x), top: pct(m.y), width: pct(m.w), height: pct(m.h) }} />
          ))}
          <div className={`absolute inset-0 ${onPoint ? 'cursor-crosshair' : ''}`} onClick={(e) => onPoint?.(relative(e as unknown as PointerEvent, e.currentTarget))}>
            {children}
          </div>
        </div>
      </div>
      <IconButton label={zoom ? 'Smaller' : 'Larger'} className="absolute! top-2 right-2 border border-line bg-paper" onClick={() => setZoom(!zoom)}>
        {zoom ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
      </IconButton>
    </div>
  );
}

const TONES = { pen: 'bg-[#2446c8]', right: 'bg-[#14743f]', wrong: 'bg-[#bd2a1c]', near: 'bg-[#9a6200]' };
export type Tone = keyof typeof TONES;

/** Pictures stay on white in both themes, so markers use fixed colours. */
export function Marker({ x, y, label, tone = 'pen', active }: { x: number; y: number; label: string; tone?: Tone; active?: boolean }) {
  return (
    <span
      className={`pointer-events-none absolute flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-sm font-bold text-white shadow ${TONES[tone]} ${active ? 'ring-4 ring-[#ffe14d]' : ''}`}
      style={{ left: pct(x), top: pct(y) }}
    >
      {label}
    </span>
  );
}
