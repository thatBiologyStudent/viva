import test from 'node:test';
import assert from 'node:assert/strict';
import type { Attempt, QuestionRow } from '../../db';
import { drawExam, defaultProfile, examResult } from '../exam/exam';
import { buildQueue, DAY, questionState, requeue, startOfDay } from './schedule';

const T0 = new Date(2026, 10, 2, 15).getTime();
let n = 0;
const attempt = (days: number, score: number | null, counts = true): Attempt => ({
  id: `a${++n}`, questionId: 'q', subjectId: 's', at: T0 + days * DAY, score, mode: 'practice', sessionId: 'x', counts, answer: {},
});
const inDays = (s: { due: number | null }, from = T0) => Math.round((s.due! - startOfDay(from)) / DAY);

test('good answers wait longer than bad ones, and gaps grow', () => {
  const bad = questionState(3, [attempt(0, 0.2)], undefined, T0);
  const good = questionState(3, [attempt(0, 1)], undefined, T0);
  assert.ok(inDays(bad) >= 1 && inDays(bad) < inDays(good), `${inDays(bad)} < ${inDays(good)}`);
  const d = inDays(good);
  const again = questionState(3, [attempt(0, 1), attempt(d, 1)], undefined, T0 + d * DAY);
  assert.ok(inDays(again) - d > d);
});

test('important questions come back sooner', () => {
  const a = [attempt(0, 1)];
  assert.ok(inDays(questionState(5, a, undefined, T0)) < inDays(questionState(1, a, undefined, T0)));
});

test('everything returns before the exam; important ones again in the last two days', () => {
  const exam = '2026-11-12'; // 10 days after T0
  assert.ok(inDays(questionState(2, [attempt(0, 1)], exam, T0)) <= 5);
  const often = [0, 3, 6].map((d) => attempt(d, 1));
  assert.ok(inDays(questionState(5, often, exam, T0 + 6 * DAY)) <= 8);
  // Seen inside the final window: no second forced review.
  const done = questionState(5, [...often, attempt(8, 1)], exam, T0 + 8 * DAY);
  assert.ok(inDays(done) > 8);
  // After the exam its date no longer matters.
  assert.ok(inDays(questionState(1, [attempt(0, 1)], '2026-11-01', T0)) > 5);
});

test('the order in which answers arrive from another device does not matter', () => {
  const list = [attempt(0, 1), attempt(2, 0.4), attempt(2.1, 1, false), attempt(4, 0.8), attempt(5, null)];
  const a = questionState(4, list, '2026-12-01', T0 + 6 * DAY);
  assert.deepEqual(questionState(4, [...list].reverse(), '2026-12-01', T0 + 6 * DAY), a);
  assert.equal(a.attempts, 5);
});

test('repeats inside a session do not move the long-term schedule', () => {
  const first = attempt(0, 0.2);
  assert.equal(questionState(3, [first], undefined, T0).due, questionState(3, [first, attempt(0.01, 1, false)], undefined, T0).due);
});

const row = (id: string, importance: number, extra: Partial<QuestionRow> = {}): QuestionRow =>
  ({ id, deckId: 'd', subjectId: 's', order: n++, type: 'multiple_choice', topic: id, importance, data: { points: 1 }, ...extra }) as QuestionRow;

test('the queue mixes due and new questions, important first', () => {
  const qs = [row('low', 1), row('high', 5), ...Array.from({ length: 20 }, (_, i) => row(`due${i}`, 3))];
  const states = new Map(qs.filter((q) => q.id.startsWith('due')).map((q) => [q.id, questionState(3, [attempt(-9, 0.2)], undefined, T0)]));
  const queue = buildQueue(qs, states, 8, T0).map((q) => q.id);
  assert.equal(queue.length, 8);
  assert.deepEqual(queue.slice(-2), ['high', 'low']);
});

test('a missed question returns 5 to 8 questions later', () => {
  const rest = Array.from({ length: 12 }, (_, i) => String(i));
  assert.equal(requeue(rest, 'x', () => 0).indexOf('x'), 5);
  assert.equal(requeue(rest, 'x', () => 0.99).indexOf('x'), 8);
  assert.deepEqual(requeue([], 'x'), ['x']);
});

test('mock exams follow the profile, favour likely questions and spread topics', () => {
  const pool = [...Array.from({ length: 10 }, (_, i) => row(`hi${i}`, 5, { topic: 'A' })), ...Array.from({ length: 10 }, (_, i) => row(`lo${i}`, 1, { topic: 'B' })), row('essay', 3, { type: 'long_answer' })];
  let high = 0;
  for (let i = 0; i < 300; i++) {
    const e = drawExam({ duration_minutes: 10, sections: [{ type: 'multiple_choice', count: 4, points_each: 2 }, { type: 'long_answer', count: 2 }] }, pool);
    assert.equal(e.items.length, 5);
    assert.equal(new Set(e.items.map((x) => x.questionId)).size, 5);
    assert.deepEqual(e.short, [{ type: 'long_answer', wanted: 2, got: 1 }]);
    high += e.items.filter((x) => x.questionId.startsWith('hi')).length;
  }
  assert.ok(high / 1200 > 0.65 && high / 1200 < 0.95, String(high / 1200));
  assert.equal(defaultProfile(pool).sections.length, 2);
});

test('questions without a topic are not held back in mock exams', () => {
  const pool = [...Array.from({ length: 20 }, (_, i) => row(`past${i}`, 3, { topic: '' })), ...Array.from({ length: 20 }, (_, i) => row(`t${i}`, 3, { topic: `T${i}` }))];
  let past = 0;
  for (let i = 0; i < 300; i++) past += drawExam({ duration_minutes: 10, sections: [{ type: 'multiple_choice', count: 10 }] }, pool).items.filter((x) => x.questionId.startsWith('past')).length;
  assert.ok(past / 3000 > 0.44 && past / 3000 < 0.56, String(past / 3000));
});

test('exam results skip answers that wait for grading', () => {
  const qs = new Map([row('a', 3), row('b', 3), row('c', 3)].map((q) => [q.id, q]));
  const at = (id: string, score: number | null) => ({ ...attempt(0, score), questionId: id });
  const r = examResult([{ questionId: 'a', points: 2 }, { questionId: 'b', points: 4 }, { questionId: 'c', points: 5 }], [at('a', 1), at('b', 0.5), at('c', null)], qs);
  assert.deepEqual([r.points, r.max, r.pending], [4, 6, 1]);
  assert.equal(r.byTopic[0].key, 'b');
});
