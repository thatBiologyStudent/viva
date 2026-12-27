import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleDeck } from '../../../fixtures/build-cases';
import { VivaDatabase, type Attempt, type QuestionRow } from '../../db';
import { addSources, deleteDeck, importDeck, removeSource } from '../../db/library';
import type { Question } from '../../format/types';
import { memoryStore } from '../sync/clock';
import { askAbout, askPrompt, describeAnswer, estimateTokens, fitSources, MAX_PROMPT, sourcesFor } from './ask';

const row = (data: Partial<Question>): QuestionRow => ({ id: 'd/q', deckId: 'd', subjectId: 's', order: 0, type: data.type!, topic: 'Topic', importance: 3, data: { id: 'q', prompt: 'Which?', points: 1, importance: 3, ...data } as Question });
const attempt = (extra: Partial<Attempt>): Attempt => ({ id: 'a', questionId: 'd/q', subjectId: 's', at: 1, score: 0, mode: 'practice', sessionId: 'x', counts: true, answer: {}, ...extra });
const mc = row({ type: 'multiple_choice', options: [{ text: 'Red', why: 'no' }, { text: 'Blue', correct: true }, { text: 'Green' }] });

test('options are named in the order the student sees, with what was chosen and what is right', () => {
  const t = describeAnswer(mc, attempt({ answer: { choices: [0] } }), [1, 2, 0]);
  assert.match(t, /1 \(A\)\. Blue \[right\]/);
  assert.match(t, /3 \(C\)\. Red \[wrong, chosen by the student\] Reason given: no/);
});

test('every question type can be described', () => {
  for (const q of exampleDeck().questions as Question[]) {
    const t = describeAnswer(row(q), attempt({ answer: { text: 'x', texts: {}, entries: ['x'], mode: 'type' } }));
    assert.ok(t.includes(q.prompt) && !t.includes('undefined'), t);
  }
});

test('a source that fits is sent whole; a longer one only with the passages that matter', () => {
  const small = [{ name: 'a.md', text: '# One\ntext' }];
  assert.ok(fitSources(small, 'x', 1000).whole);
  const filler = Array.from({ length: 900 }, (_, i) => `## Section ${i}\n${'Unrelated words about something general. '.repeat(12)}`);
  filler[700] = '## Scope three emissions\nUpstream purchases belong to scope three, never scope one.';
  const long = [{ name: 'long.md', text: filler.join('\n\n') }];
  assert.ok(long[0].text.length > MAX_PROMPT);
  const cut = fitSources(long, 'Which upstream emissions belong to scope three?', 5000);
  assert.ok(!cut.whole && cut.text.length <= 5000, String(cut.text.length));
  assert.match(cut.text, /never scope one/);
  const p = askPrompt({ row: mc, attempt: attempt({}), sources: long, turns: Array.from({ length: 80 }, () => ({ by: 'ai' as const, text: 'y'.repeat(1000) })), question: 'Why scope three?' });
  assert.ok(p.length <= MAX_PROMPT, String(p.length));
  assert.ok(estimateTokens(p) < 64_000);
  assert.match(p, /never scope one/);
  assert.ok(p.endsWith('Why scope three?'));
});

test('token estimates are in the right range', () => {
  const n = estimateTokens('The quick brown fox jumps over the lazy dog. '.repeat(100));
  assert.ok(n >= 900 && n <= 1100, String(n));
});

test('asking keeps the conversation with the answer and uses the right sources', async () => {
  const db = new VivaDatabase('ask', memoryStore());
  const file = (id: string, sources?: { name: string; text: string }[]) => ({ fileName: 'x', issues: [], images: new Map([['images/cell.png', new Blob(['x'], { type: 'image/png' })]]), sources, deck: { ...exampleDeck(), id } });
  await importDeck(file('one', [{ name: 'guide.md', text: 'The membrane is a barrier.' }]), {}, db);
  await importDeck(file('exam'), {}, db);
  const q = (await db.questions.where('deckId').equals('one').first())!;
  await db.attempts.put(attempt({ questionId: q.id, answer: { choices: [0] } }));
  const seen: string[] = [];
  const ai = { vibe: async () => '', api: async (_: unknown, p: string, structured?: boolean) => (assert.equal(structured, false), seen.push(p), ` Reply ${seen.length} `) };
  await askAbout(q, 'a', 'Why?', 'api', undefined, db, ai);
  await askAbout(q, 'a', 'And then?', 'api', undefined, db, ai);
  assert.deepEqual((await db.attempts.get('a'))!.chat!.map((t) => t.text), ['Why?', 'Reply 1', 'And then?', 'Reply 2']);
  assert.match(seen[0], /membrane is a barrier/);
  assert.match(seen[1], /STUDENT: Why\?\n\nYOU: Reply 1/);
  await assert.rejects(askAbout(q, 'a', 'x', 'vibe', undefined, db, ai), /empty/);
  assert.equal((await db.attempts.get('a'))!.chat!.length, 4, 'a failure adds nothing');

  const other = (await db.questions.where('deckId').equals('exam').first())!;
  assert.deepEqual(await sourcesFor(other, db), { files: [{ name: 'guide.md', text: 'The membrane is a barrier.' }], borrowed: true });
  await addSources('one', [{ name: 'guide.md', text: 'New' }, { name: 'b.txt', text: 'B' }], db);
  await importDeck(file('one'), {}, db);
  assert.deepEqual((await sourcesFor(q, db)).files.map((f) => f.text), ['New', 'B'], 'an import without a source keeps them');
  await removeSource('one', 'b.txt', db);
  await deleteDeck('one', db);
  assert.equal(await db.sources.count(), 0);
});
