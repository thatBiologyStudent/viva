import type { Attempt, QuestionRow } from '../../db';

export const DAY = 86_400_000;

/** Local midnight at the start of the exam day. */
export function examTime(date?: string): number | null {
  if (!date) return null;
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

export function startOfDay(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

const dayGap = (from: number, to: number) => Math.round((startOfDay(to) - startOfDay(from)) / DAY);

function addDays(t: number, n: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/** Percent that counts as good enough in a subject that has no goal of its own. */
export const GOOD_ENOUGH = 70;
/** Days before the exam in which good enough questions are offered once more. */
const FINAL_DAYS = 7;
const LONGEST_WAIT = 28;

/** What a subject asks for. */
export interface Goal {
  /** Percent; reached means done. */
  goodEnough?: number;
  /** YYYY-MM-DD */
  examDate?: string;
}

export interface QuestionState {
  /** `new`: never answered. `solid`: good enough. `learning`: below that, or still to be graded. */
  status: 'new' | 'learning' | 'solid';
  /** Start of the day it should come back; null when it should not. */
  due: number | null;
  /** How far the last answer was from good enough: 0 (reached) to 1 (nothing right). */
  gap: number;
  lastScore: number | null;
  lastAt: number | null;
  attempts: number;
}

export const NEW_STATE: QuestionState = { status: 'new', due: null, gap: 0, lastScore: null, lastAt: null, attempts: 0 };

/** The more was wrong, the sooner it returns. */
const firstWait = (gap: number) => (gap > 2 / 3 ? 2 : gap > 1 / 3 ? 4 : 7);

/**
 * Work out the schedule from the answers alone, in the order they were given. Two devices that
 * hold the same answers therefore always agree, whatever order the answers arrived in.
 */
export function questionState(attempts: Attempt[], goal: Goal = {}, now = Date.now()): QuestionState {
  if (attempts.length === 0) return NEW_STATE;
  const target = goal.goodEnough ?? GOOD_ENOUGH;
  // Whole percent, as shown on screen: what reads "70 %" reaches 70 %.
  const gapOf = (a: Attempt) => Math.max(0, 1 - Math.round(a.score! * 100) / target);
  const sorted = [...attempts].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const counted = sorted.filter((a) => a.counts);
  const graded = counted.filter((a) => a.score !== null);
  // Without a grade nothing is known about it: treat it as quite wrong, so it is not lost.
  const last = graded[graded.length - 1] ?? sorted[sorted.length - 1];
  const from = (counted[counted.length - 1] ?? last).at;
  const gap = last.score === null ? 0.5 : gapOf(last);
  const base = { gap, lastScore: last.score, lastAt: sorted[sorted.length - 1].at, attempts: attempts.length };

  const exam = examTime(goal.examDate);
  const ahead = exam !== null && exam >= startOfDay(now) ? exam : null;
  if (gap === 0) {
    const final = ahead === null ? null : addDays(ahead, -FINAL_DAYS);
    return { ...base, status: 'solid', due: final !== null && from < final ? final : null };
  }
  // Every further miss in a row doubles the wait, so a hard question cannot block the others.
  let misses = 0;
  while (misses < graded.length && gapOf(graded[graded.length - 1 - misses]) > 0) misses++;
  let wait = Math.min(LONGEST_WAIT, firstWait(gap) * 2 ** Math.max(0, misses - 1));
  if (ahead !== null) {
    // At most half of the time that was left, so it comes back before the exam.
    const left = dayGap(from, ahead);
    if (left > 0) wait = Math.min(wait, Math.ceil(left / 2));
  }
  return { ...base, status: 'learning', due: addDays(from, wait) };
}

export function groupAttempts(attempts: Attempt[]): Map<string, Attempt[]> {
  const out = new Map<string, Attempt[]>();
  for (const a of attempts) {
    const list = out.get(a.questionId);
    if (list) list.push(a);
    else out.set(a.questionId, [a]);
  }
  return out;
}

export function allStates(questions: QuestionRow[], attempts: Attempt[], goals: Map<string, Goal>, now = Date.now()) {
  const groups = groupAttempts(attempts);
  return new Map(questions.map((q) => [q.id, questionState(groups.get(q.id) ?? [], goals.get(q.subjectId), now)]));
}

export const isDue = (s: QuestionState | undefined, now = Date.now()) => s?.due != null && s.due <= now;

const likely = (q: QuestionRow) => q.importance + (q.data.source?.kind === 'past_exam' ? 0.5 : 0);
const byLikely = (a: QuestionRow, b: QuestionRow) => likely(b) - likely(a) || (a.deckId < b.deckId ? -1 : a.deckId > b.deckId ? 1 : a.order - b.order);

/**
 * First everything never answered, then what was wrong and has waited long enough, the worst first,
 * and last, close to the exam, what was good enough. `size` 0 means no limit.
 */
export function buildQueue(questions: QuestionRow[], states: Map<string, QuestionState>, size: number, now = Date.now()): QuestionRow[] {
  const state = (q: QuestionRow) => states.get(q.id) ?? NEW_STATE;
  const fresh = questions.filter((q) => state(q).status === 'new').sort(byLikely);
  const due = (status: QuestionState['status']) => questions.filter((q) => state(q).status === status && isDue(state(q), now));
  // Each earlier try lowers it, so a few hard questions cannot crowd out those asked only once.
  const urgency = (q: QuestionRow) => 5 * state(q).gap + likely(q) - 2 * state(q).attempts;
  const wrong = due('learning').sort((a, b) => urgency(b) - urgency(a) || byLikely(a, b));
  const queue = [...fresh, ...wrong, ...due('solid').sort(byLikely)];
  return size ? queue.slice(0, size) : queue;
}

/** Extra practice, whether it is time or not: not seen today first, then the furthest from good enough. */
export function weakest(questions: QuestionRow[], states: Map<string, QuestionState>, size: number, now = Date.now()): QuestionRow[] {
  const state = (q: QuestionRow) => states.get(q.id) ?? NEW_STATE;
  const weak = questions.filter((q) => state(q).status === 'learning');
  const today = startOfDay(now);
  const seen = (q: QuestionRow) => Number((state(q).lastAt ?? 0) >= today);
  const list = (weak.length ? weak : [...questions]).sort((a, b) => seen(a) - seen(b) || state(b).gap - state(a).gap || (state(a).lastScore ?? 0) - (state(b).lastScore ?? 0) || byLikely(a, b));
  return size ? list.slice(0, size) : list;
}
