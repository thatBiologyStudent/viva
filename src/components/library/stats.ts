import type { Table } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type DeckRow, type ExamDraft, type QuestionRow, type Subject } from '../../db';
import { allStates, examTime, isDue, startOfDay, DAY, type QuestionState } from '../../services/schedule/schedule';

export interface Library {
  subjects: Subject[];
  decks: DeckRow[];
  questions: QuestionRow[];
  states: Map<string, QuestionState>;
  drafts: ExamDraft[];
}

export function useLibrary(subjectId?: string): Library | undefined {
  return useLiveQuery(async () => {
    const of = <T,>(t: Table<T, string>): Promise<T[]> => Promise.resolve(subjectId ? t.where('subjectId').equals(subjectId).toArray() : t.toArray());
    const [subjects, decks, questions, drafts] = await Promise.all([db.subjects.toArray(), of(db.decks), of(db.questions), of(db.drafts)]);
    // By question, not by the attempt's own subject: a deck may have been moved since.
    const attempts = subjectId ? await db.attempts.where('questionId').anyOf(questions.map((q) => q.id)).toArray() : await db.attempts.toArray();
    const goals = new Map(subjects.map((s) => [s.id, s]));
    return { subjects, decks, questions, drafts, states: allStates(questions, attempts, goals) };
  }, [subjectId]);
}

export interface Counts {
  total: number;
  solid: number;
  learning: number;
  fresh: number;
  /** Not good enough yet, and time to repeat. */
  due: number;
  /** Good enough, for a last look before the exam. */
  check: number;
  /** When the next review falls due, if none is due now. */
  next: number | null;
}

export function count(questions: QuestionRow[], states: Map<string, QuestionState>): Counts {
  const c: Counts = { total: questions.length, solid: 0, learning: 0, fresh: 0, due: 0, check: 0, next: null };
  for (const q of questions) {
    const s = states.get(q.id);
    if (!s || s.status === 'new') c.fresh++;
    else c[s.status]++;
    if (isDue(s)) c[s!.status === 'solid' ? 'check' : 'due']++;
    else if (s?.status === 'learning' && s.due != null && (c.next === null || s.due < c.next)) c.next = s.due;
  }
  return c;
}

export function examText(date?: string): string | null {
  const t = examTime(date);
  if (t === null) return null;
  const days = Math.round((t - startOfDay(Date.now())) / DAY);
  if (days < 0) return 'Exam is over';
  return days === 0 ? 'Exam today' : days === 1 ? 'Exam tomorrow' : `Exam in ${days} days`;
}

export function dayText(date?: string): string {
  const t = examTime(date);
  return t === null ? 'No date' : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** What there is to do in a set of questions, in one line. */
export function todoText(c: Counts): string {
  if (!c.total) return 'No questions yet';
  const repeat = c.due > 0 && `${c.due} to repeat`;
  if (c.fresh) return [`First run: ${c.total - c.fresh} of ${c.total} answered`, repeat && `then ${repeat}`].filter(Boolean).join(', ');
  if (repeat) return `Today: ${repeat}`;
  if (c.check) return `${c.check} good enough, for a last look before the exam`;
  if (!c.learning) return 'All good enough';
  const days = c.next === null ? 0 : Math.round((startOfDay(c.next) - startOfDay(Date.now())) / DAY);
  return `Done for today.${days > 0 ? ` Next repeats ${days === 1 ? 'tomorrow' : `in ${days} days`}.` : ''}`;
}

/** The same for the sidebar, where there is little room. */
export function todoShort(c: Counts): string {
  return !c.total ? 'Empty' : c.fresh ? `${c.fresh} new` : c.due ? `${c.due} to repeat` : c.check ? `${c.check} to look over` : 'Done for today';
}

/** Subjects with an exam ahead first, the nearest on top. */
export function bySoonestExam(subjects: Subject[]): Subject[] {
  const today = new Date().toLocaleDateString('sv');
  const key = (d?: string) => (d && d >= today ? d : '9999');
  return [...subjects].sort((a, b) => key(a.examDate).localeCompare(key(b.examDate)) || a.name.localeCompare(b.name));
}

export function dueText(s?: QuestionState): string {
  if (!s || s.status === 'new') return 'Not started';
  if (s.status === 'solid') return isDue(s) ? 'Good enough, last look before the exam' : 'Good enough';
  const days = Math.round((s.due! - startOfDay(Date.now())) / DAY);
  return days <= 0 ? 'Repeat today' : days === 1 ? 'Repeat tomorrow' : `Repeat in ${days} days`;
}

/** What happens to a question that was just answered. */
export function returnText(s: QuestionState): string {
  if (s.status === 'solid') return 'Good enough.';
  const days = Math.max(1, Math.round((s.due! - startOfDay(Date.now())) / DAY));
  return `Comes back ${days === 1 ? 'tomorrow' : `in ${days} days`} at the earliest.`;
}
