import type { DeckFile } from '../format/read';
import type { Deck, DeckKind, Question } from '../format/types';
import { db, type DeckRow, type SourceText, type QuestionRow, type Subject, type VivaDatabase } from './index';

export function subjectKey(name: string): string {
  return `s:${name.trim().replace(/\s+/g, ' ').toLowerCase()}`;
}

export function matchSubject(name: string, subjects: Subject[]): Subject | undefined {
  const key = subjectKey(name);
  return subjects.find((s) => s.aliases.includes(key)) ?? subjects.find((s) => s.id === key || subjectKey(s.name) === key);
}

export interface ImportPreview {
  file: DeckFile;
  existing?: DeckRow;
  added: number;
  changed: number;
  removed: number;
  /** Questions edited in the app that the new file would change. */
  editedConflicts: number;
}

const same = (a: Question, b: Question) => JSON.stringify(a) === JSON.stringify(b);

export async function previewImport(file: DeckFile, target: VivaDatabase = db): Promise<ImportPreview> {
  const out: ImportPreview = { file, added: 0, changed: 0, removed: 0, editedConflicts: 0 };
  if (!file.deck) return out;
  out.existing = await target.decks.get(file.deck.id);
  const old = new Map((await target.questions.where('deckId').equals(file.deck.id).toArray()).map((q) => [q.id, q]));
  for (const q of file.deck.questions) {
    const id = `${file.deck.id}/${q.id}`;
    const prev = old.get(id);
    old.delete(id);
    if (!prev) out.added++;
    else if (!same(prev.data, q)) {
      if (prev.editedAt) out.editedConflicts++;
      else out.changed++;
    }
  }
  out.removed = [...old.values()].filter((q) => !q.own).length;
  return out;
}

async function sha256(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ImportOptions {
  /** Put the deck here instead of the subject named in the file. */
  subjectId?: string;
  /** Replace questions that were edited in the app. */
  overwriteEdited?: boolean;
}

/** Add a deck, or update the one with the same id. Answers stay linked to their questions. */
export async function importDeck(file: DeckFile, opts: ImportOptions = {}, target: VivaDatabase = db): Promise<string> {
  const deck = file.deck as Deck;
  // Hash before the transaction: IndexedDB closes a transaction that waits for anything else.
  const imageIds = new Map<string, string>();
  for (const q of deck.questions) {
    const name = q.image?.file;
    if (name && !imageIds.has(name)) imageIds.set(name, await sha256(file.images.get(name)!));
  }
  const now = Date.now();
  let subjectId = '';
  await target.transaction('rw', [target.subjects, target.decks, target.sources, target.questions, target.mediaBlobs, target.tombstones], async () => {
    const subjects = await target.subjects.toArray();
    const chosen = opts.subjectId ? subjects.find((s) => s.id === opts.subjectId) : matchSubject(deck.subject, subjects);
    if (chosen) {
      subjectId = chosen.id;
      const patch: Partial<Subject> = {};
      const key = subjectKey(deck.subject);
      if (matchSubject(deck.subject, [chosen]) === undefined) patch.aliases = [...chosen.aliases, key];
      if (!chosen.profile && deck.exam_profile) patch.profile = deck.exam_profile;
      if (Object.keys(patch).length) await target.subjects.update(chosen.id, patch);
    } else {
      subjectId = subjectKey(deck.subject);
      await target.subjects.put({ id: subjectId, name: deck.subject.trim(), aliases: [], profile: deck.exam_profile, createdAt: now });
    }

    for (const [name, id] of imageIds) {
      if (await target.mediaBlobs.get(id)) continue;
      const blob = file.images.get(name)!;
      await target.mediaBlobs.put({ id, blob, mime_type: blob.type, created_at: now });
    }

    const old = new Map((await target.questions.where('deckId').equals(deck.id).toArray()).map((q) => [q.id, q]));
    for (const [order, q] of deck.questions.entries()) {
      const id = `${deck.id}/${q.id}`;
      const prev = old.get(id);
      old.delete(id);
      if (prev?.editedAt && !opts.overwriteEdited) {
        if (prev.order !== order || prev.subjectId !== subjectId) await target.questions.update(id, { order, subjectId });
        continue;
      }
      const row: QuestionRow = {
        id,
        deckId: deck.id,
        subjectId,
        order,
        type: q.type,
        topic: q.topic?.trim() ?? '',
        importance: q.importance,
        data: q,
        imageId: q.image && imageIds.get(q.image.file),
      };
      await target.questions.put(row);
    }
    const gone = [...old.values()].filter((q) => !q.own);
    if (gone.length) await target.questions.bulkDelete(gone.map((q) => q.id));
    for (const q of old.values()) if (q.own && q.subjectId !== subjectId) await target.questions.update(q.id, { subjectId });
    await target.decks.put({
      id: deck.id,
      subjectId,
      title: deck.title,
      // A file that does not say keeps what was chosen in the app.
      kind: deck.kind ?? (await target.decks.get(deck.id))?.kind,
      minutes: deck.exam_profile?.duration_minutes,
      lectureDate: deck.lecture_date,
      language: deck.language,
      sources: deck.sources,
      importedAt: now,
    });
    if (file.sources?.length) await addSources(deck.id, file.sources, target);
  });
  await removeUnusedImages(target);
  return subjectId;
}

/** Add source texts to a deck; one with the same name is replaced. */
export async function addSources(deckId: string, files: SourceText[], target: VivaDatabase = db): Promise<void> {
  await target.transaction('rw', [target.sources, target.tombstones], async () => {
    const old = (await target.sources.get(deckId))?.files ?? [];
    const next = new Map([...old, ...files].map((f) => [f.name, f]));
    const list = [...next.values()];
    if (JSON.stringify(list) !== JSON.stringify(old)) await target.sources.put({ id: deckId, files: list });
  });
}

export async function removeSource(deckId: string, name: string, target: VivaDatabase = db): Promise<void> {
  await target.transaction('rw', [target.sources, target.tombstones], async () => {
    const files = ((await target.sources.get(deckId))?.files ?? []).filter((f) => f.name !== name);
    if (files.length) await target.sources.put({ id: deckId, files });
    else await target.sources.delete(deckId);
  });
}

/** Each device tidies up for itself; another one may still need the image, so nothing is synced. */
export async function removeUnusedImages(target: VivaDatabase = db): Promise<void> {
  // Asked picture by picture: listing all keys of the index fails in WebKit ("Unable to open cursor")
  // when there are many questions and none has a picture.
  try {
    const all = await target.mediaBlobs.toCollection().primaryKeys();
    const uses = await Promise.all(all.map((id) => target.questions.where('imageId').equals(id).count()));
    const gone = all.filter((_, i) => !uses[i]);
    if (gone.length) await target.quietly([target.mediaBlobs], () => target.mediaBlobs.bulkDelete(gone));
  } catch (e) {
    // What it was called after is already saved. The next start tries again.
    console.warn('Unused pictures were not removed', e);
  }
}

/** Store a picture chosen in the editor. Hashed before any transaction, as above. */
async function savePicture(blob: Blob, target: VivaDatabase): Promise<string> {
  const id = await sha256(blob);
  if (!(await target.mediaBlobs.get(id))) await target.mediaBlobs.put({ id, blob, mime_type: blob.type, created_at: Date.now() });
  return id;
}

/** `picture`: a newly chosen image; without one the question keeps the image it has. */
export async function saveQuestion(id: string, q: Question, target: VivaDatabase = db, picture?: Blob): Promise<void> {
  const prev = await target.questions.get(id);
  const imageId = !q.image ? undefined : picture ? await savePicture(picture, target) : prev?.imageId;
  await target.questions.update(id, { data: q, topic: q.topic?.trim() ?? '', importance: q.importance, imageId, editedAt: Date.now() });
  if (prev?.imageId !== imageId) await removeUnusedImages(target);
}

/** After everything from a file, in the order they were written. */
const OWN_ORDER = 1_000_000;

export async function createQuestion(deckId: string, q: Question, picture?: Blob, target: VivaDatabase = db): Promise<string> {
  const deck = await target.decks.get(deckId);
  if (!deck) throw new Error('This lecture no longer exists.');
  const data: Question = { ...q, id: `own-${crypto.randomUUID()}`, ...(deck.kind === 'past_exam' && { source: { kind: 'past_exam', ref: deck.title } }) };
  const last = Math.max(OWN_ORDER - 1, ...(await target.questions.where('deckId').equals(deckId).toArray()).map((r) => r.order));
  const imageId = picture && data.image ? await savePicture(picture, target) : undefined;
  const id = `${deckId}/${data.id}`;
  await target.questions.put({ id, deckId, subjectId: deck.subjectId, order: last + 1, type: data.type, topic: data.topic?.trim() ?? '', importance: data.importance, data, imageId, own: true });
  return id;
}

/** An empty lecture or past exam to write questions into. A subject name that exists is reused. */
export async function createDeck(d: { subject: string; title: string; kind: DeckKind; date?: string }, target: VivaDatabase = db): Promise<string> {
  const id = `own-${crypto.randomUUID()}`;
  await target.transaction('rw', [target.subjects, target.decks, target.tombstones], async () => {
    let subjectId = matchSubject(d.subject, await target.subjects.toArray())?.id;
    if (!subjectId) {
      subjectId = subjectKey(d.subject);
      await target.subjects.put({ id: subjectId, name: d.subject.trim(), aliases: [], createdAt: Date.now() });
    }
    await target.decks.put({ id, subjectId, title: d.title.trim(), kind: d.kind, lectureDate: d.date || undefined, importedAt: Date.now() });
  });
  return id;
}

export async function deleteQuestion(id: string, target: VivaDatabase = db): Promise<void> {
  await target.transaction('rw', [target.questions, target.attempts, target.tombstones], async () => {
    await target.attempts.where('questionId').equals(id).delete();
    await target.questions.delete(id);
  });
  await removeUnusedImages(target);
}

export async function deleteDeck(id: string, target: VivaDatabase = db): Promise<void> {
  const ids = await target.questions.where('deckId').equals(id).primaryKeys();
  await target.transaction('rw', [target.decks, target.sources, target.questions, target.attempts, target.tombstones], async () => {
    await target.attempts.where('questionId').anyOf(ids).delete();
    await target.questions.bulkDelete(ids);
    await target.sources.delete(id);
    await target.decks.delete(id);
  });
  await removeUnusedImages(target);
}

export async function deleteSubject(id: string, target: VivaDatabase = db): Promise<void> {
  await target.transaction(
    'rw',
    [target.subjects, target.decks, target.sources, target.questions, target.attempts, target.exams, target.drafts, target.tombstones],
    async () => {
      await target.sources.bulkDelete(await target.decks.where('subjectId').equals(id).primaryKeys());
      for (const t of [target.attempts, target.questions, target.decks, target.exams, target.drafts]) await t.where('subjectId').equals(id).delete();
      await target.subjects.delete(id);
    }
  );
  await removeUnusedImages(target);
}
