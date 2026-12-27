import test from 'node:test';
import assert from 'node:assert/strict';
import type { Attempt, QuestionRow } from '../../db';
import { drawExam, defaultProfile, examResult } from '../exam/exam';
import { buildQueue, DAY, questionState, startOfDay, weakest } from './schedule';

const T0 = new Date(2026, 10, 2, 15).getTime();
let n = 0;
const attempt = (days: number, score: number | null, counts = true): Attempt => ({
  id: `a${++n}`, questionId: 'q', subjectId: 's', at: T0 + days * DAY, score, mode: 'practice', sessionId: 'x', counts, answer: {},
});
const inDays = (s: { due: number | null }, from = T0) => Math.round((s.due! - startOfDay(from)) / DAY);

const state = (list: Attempt[], goal = {}, day = 0) => questionState(list, goal, T0 + day * DAY);

test('the more was wrong, the sooner it comes back; good enough is done', () => {
  const wait = (score: number, goodEnough?: number) => { const s = state([attempt(0, score)], { goodEnough }); return s.due === null ? s.status : inDays(s); };
  assert.deepEqual([0, 0.2, 0.3, 0.45, 0.5, 0.69, 0.7, 1].map((x) => wait(x)), [2, 2, 4, 4, 7, 7, 'solid', 'solid']);
  assert.deepEqual([0.1, 0.2, 0.4, 0.5].map((x) => wait(x, 50)), [2, 4, 7, 'solid']);
  assert.equal(wait(0.697), 'solid', 'shown as 70 %');
  assert.equal(wait(0.7, 80), 7);
});

test('each further miss doubles the wait, up to a limit; reaching the goal ends it', () => {
  const days = [0, 2, 6, 14, 30, 58];
  const waits = days.map((d, i) => inDays(state(days.slice(0, i + 1).map((x) => attempt(x, 0)), {}, d)) - d);
  assert.deepEqual(waits, [2, 4, 8, 16, 28, 28]);
  assert.equal(state([attempt(0, 0), attempt(2, 0.7)], {}, 2).status, 'solid');
  assert.equal(inDays(state([attempt(0, 0), attempt(2, 0.7), attempt(9, 0)], {}, 9)) - 9, 2, 'the count starts over');
});

test('repeats fit in before the exam, and good enough ones get one last look', () => {
  const exam = { examDate: '2026-11-12' }; // 10 days after T0
  assert.equal(inDays(state([attempt(0, 0.6)], exam)), 5);
  assert.equal(inDays(state([attempt(9, 0)], exam, 9)), 10);
  assert.equal(inDays(state([attempt(0, 1)], exam)), 3);
  assert.equal(state([attempt(0, 1), attempt(4, 1)], exam, 4).due, null);
  // After the exam its date no longer matters.
  assert.equal(inDays(state([attempt(0, 0.6)], { examDate: '2026-11-01' })), 7);
  assert.equal(state([attempt(0, 1)], { examDate: '2026-11-01' }).due, null);
});

test('the order in which answers arrive from another device does not matter', () => {
  const list = [attempt(0, 1), attempt(2, 0.4), attempt(2.1, 1, false), attempt(4, 0.6), attempt(5, null)];
  const a = state(list, {}, 6);
  assert.deepEqual(state([...list].reverse(), {}, 6), a);
  assert.deepEqual([a.attempts, a.lastScore, a.status], [5, 0.6, 'learning']);
});

test('an answer without a grade counts as seen and still comes back', () => {
  const s = state([attempt(0, null)]);
  assert.deepEqual([s.status, inDays(s)], ['learning', 4]);
});

const row = (id: string, importance: number, extra: Partial<QuestionRow> = {}): QuestionRow =>
  ({ id, deckId: 'd', subjectId: 's', order: n++, type: 'multiple_choice', topic: id, importance, data: { points: 1 }, ...extra }) as QuestionRow;

const ids = (qs: QuestionRow[]) => qs.map((q) => q.id);
const answered = (score: number, day: number, goal = {}) => state([attempt(day, score)], goal);

test('the queue: everything new, then the worst, then a last look; no limit unless asked for', () => {
  const qs = [row('ok', 5), row('near', 3), row('wrong', 3), row('waiting', 5), ...Array.from({ length: 60 }, (_, i) => row(`new${i}`, i === 7 ? 5 : 2))];
  const states = new Map([['ok', answered(1, -20, { examDate: '2026-11-05' })], ['near', answered(0.6, -9)], ['wrong', answered(0, -9)], ['waiting', answered(0, 0)]]);
  const queue = ids(buildQueue(qs, states, 0, T0));
  assert.equal(queue.length, 63);
  assert.equal(queue[0], 'new7');
  assert.deepEqual(queue.slice(-3), ['wrong', 'near', 'ok']);
  assert.equal(buildQueue(qs, states, 20, T0).length, 20);
});

test('practising the weakest again does not start with those seen today', () => {
  const qs = [row('today', 5), row('older', 1), row('done', 5)];
  const states = new Map([['today', answered(0, 0)], ['older', answered(0.6, -1)], ['done', answered(1, -1)]]);
  assert.deepEqual(ids(weakest(qs, states, 0, T0)), ['older', 'today']);
});

test('a semester: long answers that fail five times never hold back new questions', () => {
  const qs = Array.from({ length: 259 }, (_, i) => row(`s${i}`, 1 + (i % 5), { type: i % 3 ? 'multiple_choice' : 'long_answer' }));
  const later = Array.from({ length: 30 }, (_, i) => row(`late${i}`, 3));
  const log = new Map<string, Attempt[]>();
  const goal = { examDate: '2026-12-12' }; // 40 days
  let firstRun = -1, lateRun = -1;
  const repeats: number[] = [];
  for (let day = 0; day < 40; day++) {
    const pool = day >= 25 ? [...qs, ...later] : qs;
    const now = T0 + day * DAY;
    const states = new Map(pool.map((q) => [q.id, questionState(log.get(q.id) ?? [], goal, now)]));
    // Only 20 answers a day, although the queue has no limit.
    const today = buildQueue(pool, states, 0, now).slice(0, 20);
    assert.equal(new Set(ids(today)).size, today.length);
    const fresh = pool.filter((q) => !log.has(q.id)).length;
    const seen = today.filter((q) => log.has(q.id)).length;
    assert.equal(today.length - seen, Math.min(20, fresh), `day ${day}: new ones first`);
    repeats.push(seen);
    for (const q of today) {
      const list = log.get(q.id) ?? [];
      const score = q.type === 'long_answer' ? Math.min(1, 0.15 * (list.length + 1)) : list.length ? 1 : 0.5;
      log.set(q.id, [...list, attempt(day, score)]);
    }
    if (firstRun < 0 && qs.every((q) => log.has(q.id))) firstRun = day + 1;
    if (day >= 25 && lateRun < 0 && later.every((q) => log.has(q.id))) lateRun = day - 24;
  }
  assert.equal(firstRun, 13);
  assert.equal(lateRun, 2);
  const most = Math.max(...[...log.values()].map((l) => l.length));
  assert.ok(most <= 6, `asked ${most} times`);
  const choice = qs.filter((q) => q.type !== 'long_answer');
  assert.ok(choice.every((q) => log.get(q.id)!.length >= 2), 'every wrong answer came back');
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
