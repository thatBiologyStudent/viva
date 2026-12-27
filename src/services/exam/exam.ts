import type { Attempt, ExamItem, QuestionRow } from '../../db';
import { QUESTION_TYPES, type ExamProfile, type ExamSection, type QuestionType } from '../../format/types';

export interface DrawnExam {
  items: ExamItem[];
  /** Sections the question pool could not fill. */
  short: { type: QuestionType; wanted: number; got: number }[];
}

const MINUTES: Record<QuestionType, number> = { multiple_choice: 1.5, fill_gaps: 2, short_answer: 3, long_answer: 10, image_label: 3 };
const roundUp = (minutes: number) => Math.max(5, Math.ceil(minutes / 5) * 5);

/** A fair time for these questions, when the real one is not known. */
export const estimateMinutes = (questions: { type: QuestionType }[]) => roundUp(questions.reduce((s, q) => s + MINUTES[q.type], 0));

/** Without a known exam format: the mix of the questions there are, 20 at most. */
export function defaultProfile(questions: { type: QuestionType; data: { points: number } }[]): ExamProfile {
  const share = Math.min(1, 20 / Math.max(1, questions.length));
  const sections = QUESTION_TYPES.map((type): ExamSection => {
    const n = questions.filter((q) => q.type === type).length;
    return { type, count: n ? Math.max(1, Math.round(n * share)) : 0 };
  }).filter((s) => s.count > 0);
  const total = sections.reduce((s, x) => s + x.count * MINUTES[x.type], 0);
  return { duration_minutes: roundUp(total), sections };
}

/** Likely questions are drawn more often; a topic already in the exam becomes less likely.
 * Questions without a topic (from past exams) say nothing about that, so they are left alone. */
export function drawExam(profile: ExamProfile, questions: QuestionRow[], random = Math.random): DrawnExam {
  const used = new Set<string>();
  const topics = new Map<string, number>();
  const out: DrawnExam = { items: [], short: [] };
  for (const section of profile.sections) {
    let got = 0;
    for (; got < section.count; got++) {
      const pool = questions.filter((q) => q.type === section.type && !used.has(q.id));
      if (pool.length === 0) break;
      const weights = pool.map((q) => (q.importance ** 1.5 * (q.data.source?.kind === 'past_exam' ? 1.5 : 1)) / (1 + (q.topic ? (topics.get(q.topic) ?? 0) : 0)));
      let r = random() * weights.reduce((a, b) => a + b, 0);
      let k = 0;
      while (k < pool.length - 1 && (r -= weights[k]) > 0) k++;
      const q = pool[k];
      used.add(q.id);
      topics.set(q.topic, (topics.get(q.topic) ?? 0) + 1);
      out.items.push({ questionId: q.id, points: section.points_each ?? q.data.points });
    }
    if (got < section.count) out.short.push({ type: section.type, wanted: section.count, got });
  }
  return out;
}

export const NO_TOPIC = 'Without a topic';

export interface Tally {
  key: string;
  points: number;
  max: number;
}

export interface ExamResult {
  points: number;
  max: number;
  pending: number;
  byTopic: Tally[];
  byType: Tally[];
}

export function examResult(items: ExamItem[], attempts: Attempt[], questions: Map<string, QuestionRow>): ExamResult {
  const byId = new Map(attempts.map((a) => [a.questionId, a]));
  const tally = { topic: new Map<string, Tally>(), type: new Map<string, Tally>() };
  const out: ExamResult = { points: 0, max: 0, pending: 0, byTopic: [], byType: [] };
  for (const item of items) {
    const a = byId.get(item.questionId);
    if (a?.score === null) {
      out.pending++;
      continue;
    }
    const points = (a?.score ?? 0) * item.points;
    out.points += points;
    out.max += item.points;
    const q = questions.get(item.questionId);
    if (!q) continue;
    for (const [map, key] of [[tally.topic, q.topic || NO_TOPIC], [tally.type, q.type]] as const) {
      const t = map.get(key) ?? { key, points: 0, max: 0 };
      t.points += points;
      t.max += item.points;
      map.set(key, t);
    }
  }
  const worstFirst = (a: Tally, b: Tally) => a.points / a.max - b.points / b.max;
  out.byTopic = [...tally.topic.values()].sort(worstFirst);
  out.byType = [...tally.type.values()].sort(worstFirst);
  return out;
}
