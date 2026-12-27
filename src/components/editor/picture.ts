import { sniffImage } from '../../format/read';

const MAX_SIDE = 2000;
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export interface Picture {
  blob: Blob;
  /** The name it has inside a question. */
  file: string;
}

/** Make a chosen file fit for a question: phone photos are scaled down, other formats turned into JPEG. */
export async function readPicture(f: Blob): Promise<Picture> {
  const type = sniffImage(new Uint8Array(await f.slice(0, 16).arrayBuffer()));
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error('This file is not a picture the app can open. Use PNG, JPEG or WebP.');
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    let blob: Blob = f.slice(0, f.size, type ?? '');
    if (!type || scale < 1) {
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      const g = c.getContext('2d')!;
      // Pictures are shown on white; JPEG would turn see-through parts black.
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const out = await new Promise<Blob | null>((r) => c.toBlob(r, type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9));
      if (!out) throw new Error('The picture could not be read.');
      blob = out;
    }
    return { blob, file: `images/own-${crypto.randomUUID()}.${EXT[blob.type] ?? 'jpg'}` };
  } finally {
    URL.revokeObjectURL(url);
  }
}
