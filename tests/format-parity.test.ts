import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { validateDeck } from '../src/format/validate';
import { readDeckFile } from '../src/format/read';
import { cases, EXAMPLE, exampleDeck } from '../fixtures/build-cases';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../skill/viva-deck/scripts/viva.py', import.meta.url));
const python = process.platform === 'win32' ? 'python' : 'python3';
const uniq = (a: string[]) => [...new Set(a)].sort();

test('the app and the skill script report the same problems', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viva-parity-'));
  const file = path.join(dir, 'cases.json');
  fs.writeFileSync(file, JSON.stringify(cases.map((c) => c.deck)));
  const code = `
import importlib.util, json, sys
s = importlib.util.spec_from_file_location("viva", sys.argv[1]); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
print(json.dumps([[[i[0], i[1]] for i in m.Checker({"images/cell.png"}).deck(d)] for d in json.load(open(sys.argv[2], encoding="utf-8"))]))`;
  const py = JSON.parse((await run(python, ['-B', '-c', code, script, file])).stdout) as [string, string][][];
  cases.forEach((c, i) => {
    const mine = validateDeck(c.deck, ['images/cell.png']).issues;
    assert.deepEqual(uniq(mine.filter((x) => x.level === 'error').map((x) => x.code)), uniq(c.expect), `app: ${c.name}`);
    assert.deepEqual(uniq(py[i].map((x) => x.join(':'))), uniq(mine.map((x) => `${x.level}:${x.code}`)), `script: ${c.name}`);
  });
  fs.rmSync(dir, { recursive: true });
});

test('a file packed by the script opens in the app', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viva-pack-'));
  const out = path.join(dir, 'x.viva');
  const folder = path.join(dir, 'deck');
  fs.cpSync(fileURLToPath(EXAMPLE), folder, { recursive: true });
  fs.rmSync(path.join(folder, 'sources'), { recursive: true });
  await assert.rejects(run(python, ['-B', script, 'pack', folder, '-o', out]), /no source text/);
  await run(python, ['-B', script, 'pack', folder, '-o', out, '--no-source']);
  assert.deepEqual((await readDeckFile('x.viva', new Uint8Array(fs.readFileSync(out)))).sources, []);
  fs.mkdirSync(path.join(folder, 'sources'));
  fs.writeFileSync(path.join(folder, 'sources', 'Übung 4.md'), '# Zelle\nText');
  fs.writeFileSync(path.join(folder, 'sources', 'slides.pdf'), '%PDF');
  await run(python, ['-B', script, 'pack', folder, '-o', out]);
  const r = await readDeckFile('x.viva', new Uint8Array(fs.readFileSync(out)));
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.sources, [{ name: 'Übung 4.md', text: '# Zelle\nText' }]);
  assert.equal(r.deck?.questions.length, 10);
  assert.equal(r.images.get('images/cell.png')?.type, 'image/png');
  fs.rmSync(dir, { recursive: true });
});

test('a past exam needs no topics, and its questions know where they come from', async () => {
  const d = exampleDeck();
  Object.assign(d, { kind: 'past_exam', title: 'Exam 2024' });
  for (const q of d.questions) delete q.topic;
  delete d.questions[0].source;
  d.questions = d.questions.filter((q) => !q.image);
  const r = await readDeckFile('exam.json', new TextEncoder().encode(JSON.stringify(d)));
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.deck?.questions[0].source, { kind: 'past_exam', ref: 'Exam 2024' });
  assert.deepEqual(r.deck?.questions[1].source, d.questions[1].source);
});

test('bad files give a readable problem instead of an exception', async () => {
  const enc = new TextEncoder();
  assert.match((await readDeckFile('a.viva', enc.encode('PK nonsense'))).issues[0].message, /damaged/);
  assert.match((await readDeckFile('a.json', enc.encode('{oops'))).issues[0].message, /not valid JSON/);
  const bare = await readDeckFile('a.json', enc.encode(JSON.stringify(exampleDeck())));
  assert.deepEqual(bare.issues.map((i) => i.code), ['image_missing']);
});
