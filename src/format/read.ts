import { strFromU8, unzip, type Unzipped } from 'fflate';
import { validateDeck, type Issue } from './validate';
import type { Deck } from './types';

export interface DeckFile {
  fileName: string;
  deck: Deck | null;
  issues: Issue[];
  images: Map<string, Blob>;
  /** Texts the questions were written from. */
  sources?: SourceText[];
}

export interface SourceText {
  name: string;
  text: string;
}

const MAX_FILE = 200 * 1024 * 1024;
const MAX_ENTRY = 40 * 1024 * 1024;
const MAX_TOTAL = 400 * 1024 * 1024;
const MAX_ENTRIES = 2000;
const MAX_SOURCE = 2 * 1024 * 1024;

/** A source text, or what is wrong with the file. */
export function readSource(path: string, data: Uint8Array): SourceText | string {
  const name = path.split('/').pop()!;
  if (!/\.(md|markdown|txt|tex)$/i.test(name)) return 'Only text files work here: .md, .txt or .tex.';
  if (data.length > MAX_SOURCE) return 'The text is larger than 2 MB.';
  const text = strFromU8(data).replace(/^\uFEFF/, '');
  if (text.includes('\0')) return 'This is not a plain text file.';
  return text.trim() ? { name, text } : 'The file is empty.';
}

/** The image type from its first bytes; the file name is not trusted. */
export function sniffImage(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (strFromU8(b.subarray(0, 4)) === 'RIFF' && strFromU8(b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

function failure(fileName: string, message: string): DeckFile {
  return { fileName, deck: null, images: new Map(), issues: [{ level: 'error', code: 'unreadable', where: 'file', message }] };
}

function unzipSafely(data: Uint8Array): Promise<Unzipped> {
  let total = 0;
  let count = 0;
  let problem = '';
  return new Promise((resolve, reject) => {
    unzip(
      data,
      {
        filter: (f) => {
          total += f.originalSize;
          count++;
          if (f.originalSize > MAX_ENTRY || total > MAX_TOTAL || count > MAX_ENTRIES) problem = 'The file is too large.';
          return !problem && !f.name.endsWith('/') && !f.name.startsWith('__MACOSX/');
        },
      },
      (e, out) => (problem ? reject(new Error(problem)) : e ? reject(e) : resolve(out))
    );
  });
}

/** Read a `.viva`/`.zip` package or a bare `.json` deck. Never throws; problems are in `issues`. */
export async function readDeckFile(fileName: string, data: Uint8Array): Promise<DeckFile> {
  if (data.length > MAX_FILE) return failure(fileName, 'The file is too large.');
  const isZip = data[0] === 0x50 && data[1] === 0x4b;
  const images = new Map<string, Blob>();
  const sources: SourceText[] = [];
  let json: string;
  const extra: Issue[] = [];
  if (isZip) {
    let files: Unzipped;
    try {
      files = await unzipSafely(data);
    } catch (e) {
      return failure(fileName, e instanceof Error && e.message.includes('too large') ? e.message : 'The file is damaged or not a Viva file.');
    }
    const names = Object.keys(files);
    // Some zip tools put everything into one top folder.
    const deckPath = names.filter((n) => n === 'deck.json' || n.endsWith('/deck.json')).sort((a, b) => a.length - b.length)[0];
    if (!deckPath) return failure(fileName, 'There is no deck.json inside.');
    const root = deckPath.slice(0, -'deck.json'.length);
    json = strFromU8(files[deckPath]);
    for (const n of names) {
      if (n.startsWith(`${root}sources/`)) {
        const s = readSource(n, files[n]);
        if (typeof s === 'string') extra.push({ level: 'warning', code: 'source_text', where: n.slice(root.length), message: `${s} Skipped.` });
        else sources.push(s);
      }
      if (!n.startsWith(`${root}images/`)) continue;
      const rel = n.slice(root.length);
      const mime = sniffImage(files[n]);
      if (mime) images.set(rel, new Blob([files[n] as BlobPart], { type: mime }));
      else extra.push({ level: 'warning', code: 'image_type', where: rel, message: 'Not a PNG, JPEG or WebP image; skipped.' });
    }
  } else {
    json = strFromU8(data);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json.replace(/^\uFEFF/, ''));
  } catch (e) {
    return failure(fileName, `deck.json is not valid JSON: ${e instanceof Error ? e.message : e}`);
  }
  const { deck, issues } = validateDeck(raw, images.keys());
  // Every question of a past exam comes from it, whether or not the file repeats that.
  if (deck?.kind === 'past_exam') for (const q of deck.questions) q.source ??= { kind: 'past_exam', ref: deck.title };
  return { fileName, deck, images, sources, issues: [...issues, ...extra] };
}
