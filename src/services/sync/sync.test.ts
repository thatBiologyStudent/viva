import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EXAMPLE, exampleDeck } from '../../../fixtures/build-cases';
import { getSettings, saveSettings, VivaDatabase, type Attempt } from '../../db';
import { createDeck, createQuestion, deleteDeck, importDeck, previewImport, saveQuestion } from '../../db/library';
import type { DeckFile } from '../../format/read';
import type { Deck, Question } from '../../format/types';
import { questionState } from '../schedule/schedule';
import { memoryStore } from './clock';
import { newPairingCode } from './crypto';
import { pairWithHost, startPairing, syncWithHost } from './protocol';
import { getPeer, listPeers, resetSyncCursorsFor, saveSyncConfig } from './state';
import { directTransport } from './transport';

let n = 0;
async function device(name: string) {
  const db = new VivaDatabase(`test-${name}-${++n}`, memoryStore());
  await db.open();
  await saveSyncConfig(db, { deviceName: name });
  return db;
}
const tick = () => new Promise((r) => setTimeout(r, 5));
const png = new Blob([fs.readFileSync(new URL('images/cell.png', EXAMPLE))], { type: 'image/png' });
const file = (change: (d: Deck) => void = () => undefined): DeckFile => {
  const deck = exampleDeck();
  change(deck);
  return { fileName: 'x.viva', deck, issues: [], images: new Map([['images/cell.png', png]]) };
};

async function pair(host: VivaDatabase, client: VivaDatabase) {
  const code = newPairingCode();
  await startPairing(host, code);
  await pairWithHost(client, directTransport(host), code);
}
async function sync(host: VivaDatabase, client: VivaDatabase) {
  const peer = (await listPeers(client)).find((p) => p.role === 'host')!;
  return syncWithHost(client, peer, directTransport(host));
}
const Q = 'example-cellbio-2026-11-03/krebs-site';
const answer = (id: string, at: number, score: number): Attempt => ({ id, questionId: Q, subjectId: 's', at, score, mode: 'practice', sessionId: id, counts: true, answer: { choices: [1] } });

test('pairing needs the right code', async () => {
  const [host, phone] = [await device('mac'), await device('phone')];
  await startPairing(host, '1234');
  await assert.rejects(pairWithHost(phone, directTransport(host), '9999'), /Wrong pairing code/);
  await pair(host, phone);
  assert.equal((await getPeer(host, phone.clock.deviceId))?.name, 'phone');
});

test('decks and images travel, deletes too, and a quiet round moves nothing', async () => {
  const [host, phone] = [await device('mac'), await device('phone')];
  await importDeck(file(), {}, host);
  await pair(host, phone);
  await sync(host, phone);
  assert.equal(await phone.questions.count(), 10);
  const img = (await phone.questions.toArray()).find((q) => q.type === 'image_label')!.imageId!;
  assert.equal((await phone.mediaBlobs.get(img))!.blob.size, png.size);
  const idle = await sync(host, phone);
  assert.equal(idle.pulled + idle.pushed, 0);
  await tick();
  await deleteDeck('example-cellbio-2026-11-03', phone);
  await tick();
  await sync(host, phone);
  assert.equal(await host.questions.count(), 0);
  assert.equal(await host.decks.count(), 0);
});

test('questions written on the phone arrive with their picture and survive a new import on the main device', async () => {
  const [host, phone] = [await device('mac'), await device('phone')];
  await importDeck(file(), {}, host);
  await pair(host, phone);
  await sync(host, phone);
  await tick();
  const q: Question = { id: '', type: 'short_answer', prompt: 'Mine?', points: 1, importance: 3, accepted: ['yes'], image: { file: 'images/own.png' } };
  const picture = new Blob(['my picture'], { type: 'image/png' });
  const added = await createQuestion('example-cellbio-2026-11-03', q, picture, phone);
  const deck = await createDeck({ subject: 'Physics', title: 'Optics', kind: 'lecture' }, phone);
  const other = await createQuestion(deck, q, picture, phone);
  await tick();
  await sync(host, phone);
  const row = (await host.questions.get(added))!;
  assert.equal((await host.mediaBlobs.get(row.imageId!))!.blob.size, picture.size);
  assert.equal((await host.decks.get(deck))!.title, 'Optics');
  await importDeck(file((d) => void d.questions.splice(3)), {}, host);
  await tick();
  await sync(host, phone);
  for (const db of [host, phone]) {
    assert.equal(await db.questions.where('deckId').equals('example-cellbio-2026-11-03').count(), 4);
    assert.ok(await db.questions.get(added));
    assert.ok(await db.questions.get(other));
  }
});

test('answers given offline on two devices are both kept, and both agree on the schedule', async () => {
  const [host, phone] = [await device('mac'), await device('phone')];
  await importDeck(file(), {}, host);
  await pair(host, phone);
  await sync(host, phone);
  await host.attempts.put(answer('on-mac', 2_000_000, 1));
  await phone.attempts.put(answer('on-phone', 1_000_000, 0.2));
  await sync(host, phone);
  const states = [];
  for (const d of [host, phone]) {
    const all = await d.attempts.toArray();
    assert.deepEqual(all.map((a) => a.id).sort(), ['on-mac', 'on-phone']);
    states.push(questionState(all));
  }
  assert.deepEqual(states[0], states[1]);
});

test('both devices edit the same question: the newer edit wins on both', async () => {
  const [host, phone] = [await device('mac'), await device('phone')];
  await importDeck(file(), {}, host);
  await pair(host, phone);
  await sync(host, phone);
  const q = (await host.questions.get(Q))!.data;
  await saveQuestion(Q, { ...q, prompt: 'mac' }, host);
  await tick();
  await saveQuestion(Q, { ...q, prompt: 'phone' }, phone);
  await sync(host, phone);
  await sync(host, phone);
  for (const d of [host, phone]) assert.equal((await d.questions.get(Q))!.data.prompt, 'phone');
  assert.equal(await host.questions.count(), 10, 'no copies');
});

test('the host passes changes on to a third device', async () => {
  const [host, phone, pc] = [await device('mac'), await device('phone'), await device('pc')];
  await pair(host, phone);
  await pair(host, pc);
  await importDeck({ ...file(), sources: [{ name: 'a.md', text: 'Source' }] }, {}, phone);
  await sync(host, phone);
  await sync(host, pc);
  assert.equal((await pc.sources.toArray())[0].files[0].text, 'Source');
  assert.equal(await pc.questions.count(), 10);
  assert.equal(await pc.mediaBlobs.count(), 1);
});

test('settings merge field by field and API keys stay on their device', async () => {
  const [host, phone] = [await device('mac'), await device('phone')];
  await saveSettings({ theme: 'dark', api: { kind: 'openai', base_url: 'https://a', model: 'm', api_key: 'SECRET' } }, host);
  await tick();
  await saveSettings({ sessionSize: 40 }, phone);
  await pair(host, phone);
  await sync(host, phone);
  await sync(host, phone);
  for (const d of [host, phone]) {
    const s = await getSettings(d);
    assert.deepEqual([s.theme, s.sessionSize, s.api.model], ['dark', 40, 'm']);
  }
  assert.equal((await getSettings(phone)).api.api_key, '');
  assert.equal((await getSettings(host)).api.api_key, 'SECRET');
});

test('a wiped phone gets everything back and wipes nothing', async () => {
  const [host, phone] = [await device('mac'), await device('phone')];
  await importDeck(file(), {}, host);
  await pair(host, phone);
  await sync(host, phone);
  await phone.quietly([phone.questions], () => phone.questions.clear());
  await resetSyncCursorsFor(phone);
  await sync(host, phone);
  assert.equal(await host.questions.count(), 10);
  assert.equal(await phone.questions.count(), 10);
});

test('importing a newer version keeps answers and edited questions', async () => {
  const d = await device('solo');
  await importDeck(file(), {}, d);
  await d.attempts.put(answer('a', 1, 1));
  const mine = (await d.questions.get('example-cellbio-2026-11-03/pump-ratio'))!;
  await saveQuestion(mine.id, { ...mine.data, prompt: 'my wording' }, d);
  const next = file((k) => {
    k.questions.forEach((q) => (q.prompt += ' (v2)'));
    k.questions.pop();
    k.questions.push({ ...k.questions[0], id: 'brand-new' });
  });
  const p = await previewImport(next, d);
  assert.deepEqual([p.added, p.changed, p.removed, p.editedConflicts], [1, 8, 1, 1]);
  await importDeck(next, {}, d);
  assert.equal(await d.attempts.count(), 1);
  assert.equal((await d.questions.get(mine.id))!.data.prompt, 'my wording');
  assert.match((await d.questions.get(Q))!.data.prompt, /v2/);
  await importDeck(next, { overwriteEdited: true }, d);
  assert.match((await d.questions.get(mine.id))!.data.prompt, /v2/);
});

test('files are grouped by subject, whatever the capitals, and remember a chosen subject', async () => {
  const d = await device('solo');
  const s1 = await importDeck(file(), {}, d);
  const s2 = await importDeck(file((k) => ((k.id = 'two'), (k.subject = 'CELL biology  (EXAMPLE)'))), {}, d);
  assert.equal(s1, s2);
  await importDeck(file((k) => ((k.id = 'three'), (k.subject = 'Zellbio'))), { subjectId: s1 }, d);
  assert.equal(await importDeck(file((k) => ((k.id = 'four'), (k.subject = 'zellbio'))), {}, d), s1);
  assert.equal(await d.subjects.count(), 1);
  assert.equal(await d.mediaBlobs.count(), 1, 'the same image is stored once');
});
