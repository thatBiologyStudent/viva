import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { VivaDatabase } from './index';
import { createDeck, createQuestion, importDeck, previewImport, saveQuestion } from './library';
import { memoryStore } from '../services/sync/clock';
import { exampleDeck } from '../../fixtures/build-cases';
import type { DeckFile } from '../format/read';
import type { Question } from '../format/types';

const file = (questions: Question[]): DeckFile => ({ fileName: 'x', issues: [], images: new Map([['images/cell.png', new Blob(['file'], { type: 'image/png' })]]), deck: { ...exampleDeck(), questions } });
const own: Question = { id: '', type: 'short_answer', prompt: 'Mine?', points: 1, importance: 3, accepted: ['yes'] };
const pic = (text: string) => new Blob([text], { type: 'image/png' });

test('importing a file again keeps the questions written in the app', async () => {
  const db = new VivaDatabase('own1', memoryStore());
  const all = exampleDeck().questions;
  const subjectId = await importDeck(file(all), {}, db);
  const deckId = exampleDeck().id;
  const mine = await createQuestion(deckId, own, undefined, db);
  const second = await createQuestion(deckId, { ...own, prompt: 'Second' }, undefined, db);
  const next = file(all.slice(0, 3));
  assert.equal((await previewImport(next, db)).removed, all.length - 3);
  await importDeck(next, {}, db);
  const rows = (await db.questions.where('deckId').equals(deckId).toArray()).sort((a, b) => a.order - b.order);
  assert.deepEqual(rows.map((r) => r.id).slice(3), [mine, second]);
  assert.equal(rows[3].subjectId, subjectId);
});

test('an own lecture joins the subject of that name, and past exams mark their questions', async () => {
  const db = new VivaDatabase('own2', memoryStore());
  const a = await createDeck({ subject: 'Physics', title: 'Optics', kind: 'lecture' }, db);
  const b = await createDeck({ subject: ' physics ', title: 'Exam 2024', kind: 'past_exam', date: '2024-02-12' }, db);
  assert.equal(await db.subjects.count(), 1);
  assert.equal((await db.decks.get(a))?.subjectId, (await db.decks.get(b))?.subjectId);
  const q = await db.questions.get(await createQuestion(b, own, undefined, db));
  assert.deepEqual(q?.data.source, { kind: 'past_exam', ref: 'Exam 2024' });
});

test('pictures are kept with their question and tidied up when replaced or removed', async () => {
  const db = new VivaDatabase('own3', memoryStore());
  const deck = await createDeck({ subject: 'S', title: 'T', kind: 'lecture' }, db);
  const q: Question = { ...own, image: { file: 'images/a.png' } };
  const id = await createQuestion(deck, q, pic('one'), db);
  const first = (await db.questions.get(id))!.imageId!;
  assert.ok(await db.mediaBlobs.get(first));
  await saveQuestion(id, { ...q, prompt: 'Changed' }, db);
  assert.equal((await db.questions.get(id))!.imageId, first);
  await saveQuestion(id, q, db, pic('two'));
  assert.notEqual((await db.questions.get(id))!.imageId, first);
  assert.equal(await db.mediaBlobs.count(), 1);
  await saveQuestion(id, own, db);
  assert.equal((await db.questions.get(id))!.imageId, undefined);
  assert.equal(await db.mediaBlobs.count(), 0);
});
