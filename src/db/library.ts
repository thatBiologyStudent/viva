import type { DeckFile } from '../format/read';
import type { Deck, Question } from '../format/types';
import { db, type DeckRow, type QuestionRow, type Subject, type VivaDatabase } from './index';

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
  out.removed = old.size;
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
  await target.transaction('rw', [target.subjects, target.decks, target.questions, target.mediaBlobs, target.tombstones], async () => {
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
    if (old.size) await target.questions.bulkDelete([...old.keys()]);
    await target.decks.put({
      id: deck.id,
      subjectId,
      title: deck.title,
      lectureDate: deck.lecture_date,
      language: deck.language,
      sources: deck.sources,
      importedAt: now,
    });
  });
  await removeUnusedImages(target);
  return subjectId;
}

/** Each device tidies up for itself; another one may still need the image, so nothing is synced. */
export async function removeUnusedImages(target: VivaDatabase = db): Promise<void> {
  const used = new Set(await target.questions.orderBy('imageId').uniqueKeys());
  const all = await target.mediaBlobs.toCollection().primaryKeys();
  const gone = all.filter((id) => !used.has(id));
  if (gone.length) await target.quietly([target.mediaBlobs], () => target.mediaBlobs.bulkDelete(gone));
}

export async function saveQuestion(id: string, q: Question, target: VivaDatabase = db): Promise<void> {
  await target.questions.update(id, { data: q, topic: q.topic?.trim() ?? '', importance: q.importance, editedAt: Date.now() });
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
  await target.transaction('rw', [target.decks, target.questions, target.attempts, target.tombstones], async () => {
    await target.attempts.where('questionId').anyOf(ids).delete();
    await target.questions.bulkDelete(ids);
    await target.decks.delete(id);
  });
  await removeUnusedImages(target);
}

export async function deleteSubject(id: string, target: VivaDatabase = db): Promise<void> {
  await target.transaction(
    'rw',
    [target.subjects, target.decks, target.questions, target.attempts, target.exams, target.drafts, target.tombstones],
    async () => {
      for (const t of [target.attempts, target.questions, target.decks, target.exams, target.drafts]) await t.where('subjectId').equals(id).delete();
      await target.subjects.delete(id);
    }
  );
  await removeUnusedImages(target);
}
