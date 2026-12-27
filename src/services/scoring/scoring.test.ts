import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleDeck } from '../../../fixtures/build-cases';
import type { Question } from '../../format/types';
import { matchNumber, matchText } from './match';
import { checkAnswer, scoreMarks } from './score';

const q = (id: string) => exampleDeck().questions.find((x) => x.id === id) as Question;

test('capitals, accents, hyphens, umlauts and articles do not matter', () => {
  for (const [given, want] of [
    ['golgi-apparatus', 'Golgi apparatus'], ['ATPsynthase', 'ATP-Synthase'], ['Kernhuelle', 'Kernhülle'], ['kernhulle', 'Kernhülle'],
    ['der Zellkern', 'Zellkern'], ['β-Faltblatt', 'beta-Faltblatt'], ['Ca2+', 'Ca²⁺'], ['Ranvier-Schnürring', 'Ranvier Schnürring'],
  ])
    assert.equal(matchText(given, [want]), 'right', `${given} = ${want}`);
});

test('near misses are asked about, never accepted', () => {
  assert.equal(matchText('hypertonic', ['hypotonic']), 'near');
  assert.equal(matchText('mitochondrium', ['mitochondrion']), 'near');
  assert.equal(matchText('hypertonic', ['hypotonic'], ['hypertonic']), 'wrong', 'it is the answer of another gap');
  assert.equal(matchText('lysosome', ['ribosome']), 'wrong');
});

test('numbers and signs are never typos', () => {
  assert.equal(matchText('CD8', ['CD4']), 'wrong');
  assert.equal(matchText('Cl+', ['Cl-']), 'wrong');
  assert.equal(matchText('Na', ['Na+']), 'wrong');
  assert.equal(matchText("3'-Ende", ["5'-Ende"]), 'wrong');
  assert.equal(matchText('  ', ['x']), 'wrong');
});

test('numbers in German and English notation', () => {
  const nacl = { value: 0.9, tolerance: 0.05, unit: '%' };
  for (const s of ['0,9', '0.9 %', '.9', '0,93%']) assert.equal(matchNumber(s, nacl), 'right', s);
  assert.equal(matchNumber('9', nacl), 'wrong');
  assert.equal(matchNumber('0.9 M', nacl), 'near');
  for (const s of ['1250', '1.250', '1,250', '1 250', '1.25e3', '1,25 x 10^3']) assert.equal(matchNumber(s, { value: 1250 }), 'right', s);
  assert.equal(matchNumber('-70 mV', { value: -70, unit: 'mV' }), 'right');
  assert.equal(matchNumber('70 mV', { value: -70, unit: 'mV' }), 'wrong');
  assert.equal(matchNumber('no idea', { value: 0 }), 'wrong');
});

test('wrong picks cost points, but never below zero', () => {
  const m = q('active-transport');
  assert.equal(checkAnswer(m, { choices: [0, 2] }).score, 1);
  assert.equal(checkAnswer(m, { choices: [0] }).score, 0.5);
  assert.equal(checkAnswer(m, { choices: [0, 2, 1] }).score, 0.5);
  assert.equal(checkAnswer(m, { choices: [1, 3] }).score, 0);
});

test('gaps give partial credit and swapped answers are wrong', () => {
  const g = q('osmosis-gaps');
  const r = checkAnswer(g, { texts: { '1': 'hypertonic', '2': 'hypertonic', '3': '0,9' } });
  assert.deepEqual(r.parts.map((p) => p.verdict), ['wrong', 'right', 'right']);
  assert.ok(Math.abs(r.score - 2 / 3) < 1e-9);
  const typo = { texts: { '1': 'hypotonik', '2': 'hypertonic', '3': '0,9' } };
  assert.ok(checkAnswer(g, typo).score < 1);
  assert.equal(checkAnswer(g, typo, { '1': true }).score, 1, 'settled as a typo');
});

test('lists accept any order, count each item once and look at the first entries only', () => {
  const l = q('double-membrane');
  assert.equal(checkAnswer(l, { entries: ['Mitochondria', 'nucleus'] }).score, 1);
  assert.equal(checkAnswer(l, { entries: ['nucleus', 'cell nucleus'] }).score, 0.5);
  assert.equal(checkAnswer(l, { entries: ['ribosome', 'lysosome', 'nucleus'] }).score, 0);
  assert.equal(checkAnswer(l, { entries: ['nucleus'] }).score, 0.5);
});

test('clicks hit circles and outlines at any image shape', () => {
  const img = q('cell-parts');
  const at = (id: string, p: [number, number]) => checkAnswer(img, { mode: 'click', points: { [id]: p } }, undefined, 1.5).parts.find((x) => x.id === id)!.verdict;
  assert.equal(at('mitochondrion', [0.62, 0.4]), 'right');
  assert.equal(at('mitochondrion', [0.6, 0.46]), 'wrong');
  assert.equal(at('golgi', [0.53, 0.72]), 'right');
  assert.equal(at('golgi', [0.5, 0.72]), 'wrong');
});

test('key points are weighted', () => {
  const kp = [{ text: 'a', points: 2 }, { text: 'b', points: 1 }, { text: 'c', points: 1 }];
  assert.equal(scoreMarks(kp, ['hit', 'partial', 'miss']), 0.625);
  assert.throws(() => checkAnswer(q('secretion-path'), { text: 'x' }));
});
