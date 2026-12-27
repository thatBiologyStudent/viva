import { createEmptyCard, fsrs, Rating, type Card, type Grade as FsrsGrade } from 'ts-fsrs';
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

function rating(score: number): FsrsGrade {
  if (score < 0.5) return Rating.Again;
  if (score < 0.75) return Rating.Hard;
  return score < 0.95 ? Rating.Good : Rating.Easy;
}

/** Share of answers you should still know when a question comes back: 82 % to 94 %. */
const recallTarget = (importance: number) => 0.79 + 0.03 * Math.min(5, Math.max(1, importance));

const engines = new Map<number, ReturnType<typeof fsrs>>();
function engine(importance: number) {
  let e = engines.get(importance);
  if (!e) engines.set(importance, (e = fsrs({ request_retention: recallTarget(importance), enable_fuzz: false, enable_short_term: false })));
  return e;
}

export interface QuestionState {
  /** `new`: never answered. */
  status: 'new' | 'learning' | 'solid';
  /** Start of the day it should come back; null when new. */
  due: number | null;
  lastScore: number | null;
  lastAt: number | null;
  attempts: number;
}

export const NEW_STATE: QuestionState = { status: 'new', due: null, lastScore: null, lastAt: null, attempts: 0 };

/**
 * Work out the schedule from the answers alone, in the order they were given. Two devices that
 * hold the same answers therefore always agree, whatever order the answers arrived in.
 */
export function questionState(importance: number, attempts: Attempt[], examDate?: string, now = Date.now()): QuestionState {
  const graded = attempts.filter((a) => a.score !== null).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  if (graded.length === 0) return { ...NEW_STATE, attempts: attempts.length };
  const f = engine(importance);
  let card: Card | null = null;
  let lastCounted = 0;
  for (const a of graded) {
    if (!a.counts) continue;
    card ??= createEmptyCard(new Date(a.at));
    card = f.next(card, new Date(a.at), rating(a.score!)).card;
    lastCounted = a.at;
  }
  const last = graded[graded.length - 1];
  let due = startOfDay(card ? card.due.getTime() : last.at);

  const exam = examTime(examDate);
  if (exam !== null && lastCounted && exam > startOfDay(now)) {
    const left = dayGap(lastCounted, exam);
    // Never wait longer than half the time that was left, so it comes back before the exam.
    if (left > 0) due = Math.min(due, addDays(lastCounted, Math.max(1, Math.ceil(left / 2))));
    // Important questions are seen once more in the last two days.
    const finalWindow = addDays(exam, -2);
    if (importance >= 4 && lastCounted < finalWindow) due = Math.min(due, finalWindow);
  }
  const solid = (card?.stability ?? 0) >= 7 && last.score! >= 0.75;
  return { status: solid ? 'solid' : 'learning', due, lastScore: last.score, lastAt: last.at, attempts: attempts.length };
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

export function allStates(questions: QuestionRow[], attempts: Attempt[], examDates: Map<string, string | undefined>, now = Date.now()) {
  const groups = groupAttempts(attempts);
  return new Map(questions.map((q) => [q.id, questionState(q.importance, groups.get(q.id) ?? [], examDates.get(q.subjectId), now)]));
}

export const isDue = (s: QuestionState | undefined, now = Date.now()) => s?.due != null && s.due <= now;

const fromExam = (q: QuestionRow) => (q.data.source?.kind === 'past_exam' ? 0.5 : 0);

/** Due questions first, then new ones; within both, likely exam questions first. */
export function buildQueue(questions: QuestionRow[], states: Map<string, QuestionState>, size: number, now = Date.now()): QuestionRow[] {
  const due = questions
    .filter((q) => isDue(states.get(q.id), now))
    .map((q) => ({ q, rank: q.importance + fromExam(q) + Math.min(3, dayGap(states.get(q.id)!.due!, now)) + (states.get(q.id)!.lastScore! < 0.75 ? 1 : 0) }))
    .sort((a, b) => b.rank - a.rank || a.q.order - b.q.order);
  const fresh = questions
    .filter((q) => (states.get(q.id) ?? NEW_STATE).status === 'new')
    .sort((a, b) => b.importance + fromExam(b) - (a.importance + fromExam(a)) || (a.deckId < b.deckId ? -1 : a.deckId > b.deckId ? 1 : a.order - b.order));
  // Always leave some room for new material, even with many reviews waiting.
  const room = Math.min(fresh.length, Math.max(size - due.length, Math.floor(size / 4)));
  return [...due.slice(0, size - room).map((d) => d.q), ...fresh.slice(0, room)];
}

/** Extra practice when nothing is due: the weakest and oldest first. */
export function weakest(questions: QuestionRow[], states: Map<string, QuestionState>, size: number): QuestionRow[] {
  const value = (q: QuestionRow) => {
    const s = states.get(q.id) ?? NEW_STATE;
    return (s.lastScore ?? 0) - q.importance / 10 + (s.status === 'solid' ? 0.5 : 0);
  };
  return [...questions].sort((a, b) => value(a) - value(b) || (states.get(a.id)?.lastAt ?? 0) - (states.get(b.id)?.lastAt ?? 0)).slice(0, size);
}

/** Put a missed question back into the running session, 5 to 8 questions later. */
export function requeue(rest: string[], id: string, random = Math.random): string[] {
  const at = Math.min(rest.length, 5 + Math.floor(random() * 4));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}
