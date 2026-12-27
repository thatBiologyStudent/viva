import type { Answer, Grade, Mark } from '../../db';
import { isWritten, type KeyPoint, type LabelTarget, type NumericAnswer, type Question } from '../../format/types';
import { matchNumber, matchText, type Verdict } from './match';

export interface Part {
  id: string;
  verdict: Verdict;
  given: string;
  expected: string;
}

export interface Checked {
  score: number;
  parts: Part[];
}

export function expectedText(a: { accepted?: string[]; numeric?: NumericAnswer }): string {
  if (a.numeric) return [a.numeric.value, a.numeric.unit].filter((x) => x !== undefined && x !== '').join(' ');
  return a.accepted?.[0] ?? '';
}

function match(given: string, a: { accepted?: string[]; numeric?: NumericAnswer }, others: string[]): Verdict {
  return a.numeric ? matchNumber(given, a.numeric) : matchText(given, a.accepted ?? [], others);
}

export function inTarget(t: LabelTarget, [px, py]: [number, number], aspect: number): boolean {
  if (t.polygon) {
    let inside = false;
    for (let i = 0, j = t.polygon.length - 1; i < t.polygon.length; j = i++) {
      const [xi, yi] = t.polygon[i];
      const [xj, yj] = t.polygon[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  // The radius is a fraction of the width, so heights are converted to widths first.
  return Math.hypot(px - t.x, (py - t.y) / aspect) <= (t.radius ?? 0.05);
}

const average = (parts: Part[], settled: Grade['settled'], total = parts.length) =>
  total === 0 ? 0 : parts.filter((p) => p.verdict === 'right' || (p.verdict === 'near' && settled?.[p.id])).length / total;

/**
 * Check an answer that has a definitive solution. No AI is involved, here or anywhere for these.
 * `aspect` is image width / height, for clicked positions.
 */
export function checkAnswer(q: Question, a: Answer, settled?: Grade['settled'], aspect = 1): Checked {
  if (isWritten(q)) throw new Error('Written answers are graded, not checked.');
  switch (q.type) {
    case 'multiple_choice': {
      const picked = new Set(a.choices ?? []);
      const correct = q.options.filter((o) => o.correct).length;
      let right = 0;
      let wrong = 0;
      q.options.forEach((o, i) => {
        if (picked.has(i)) o.correct ? right++ : wrong++;
      });
      return { score: Math.max(0, (right - wrong) / correct), parts: [] };
    }
    case 'fill_gaps': {
      const parts = q.gaps.map((g): Part => {
        const given = a.texts?.[g.id] ?? '';
        const others = [...q.gaps.filter((o) => o !== g).flatMap((o) => o.accepted ?? []), ...(q.distractors ?? [])];
        return { id: g.id, given, expected: expectedText(g), verdict: match(given, g, others) };
      });
      return { score: average(parts, settled), parts };
    }
    case 'image_label': {
      const parts = q.targets.map((t): Part => {
        if (a.mode === 'click') {
          const p = a.points?.[t.id];
          return { id: t.id, given: p ? 'clicked' : '', expected: t.accepted[0], verdict: p && inTarget(t, p, aspect) ? 'right' : 'wrong' };
        }
        const given = a.texts?.[t.id] ?? '';
        const others = [...q.targets.filter((o) => o !== t).flatMap((o) => o.accepted), ...(q.distractors ?? [])];
        return { id: t.id, given, expected: t.accepted[0], verdict: matchText(given, t.accepted, others) };
      });
      return { score: average(parts, settled), parts };
    }
    default: {
      if (q.type === 'short_answer' && q.list) return checkList(q.list, a, settled);
      const given = a.text ?? '';
      const part: Part = { id: 'answer', given, expected: expectedText(q as { accepted?: string[] }), verdict: match(given, q as { accepted?: string[] }, []) };
      return { score: average([part], settled), parts: [part] };
    }
  }
}

function checkList(list: { items: string[][]; required: number }, a: Answer, settled: Grade['settled']): Checked {
  const free = new Set(list.items.keys());
  const entries = (a.entries ?? []).slice(0, list.required);
  while (entries.length < list.required) entries.push('');
  const parts = entries.map((given, i): Part => ({ id: String(i), given, expected: '', verdict: 'wrong' }));
  // Exact matches first, so a typo cannot take the item that another entry names correctly.
  for (const wanted of ['right', 'near'] as const) {
    for (const p of parts) {
      if (p.verdict !== 'wrong') continue;
      for (const k of free) {
        const others = list.items.filter((_, o) => o !== k).flat();
        if (matchText(p.given, list.items[k], others) !== wanted) continue;
        p.verdict = wanted;
        p.expected = list.items[k][0];
        free.delete(k);
        break;
      }
    }
  }
  return { score: average(parts, settled, list.required), parts };
}

const MARK_VALUE: Record<Mark, number> = { hit: 1, partial: 0.5, miss: 0 };

export function scoreMarks(points: KeyPoint[], marks: Mark[]): number {
  const total = points.reduce((s, p) => s + p.points, 0);
  return total === 0 ? 0 : points.reduce((s, p, i) => s + p.points * MARK_VALUE[marks[i] ?? 'miss'], 0) / total;
}

export function isBlank(q: Question, a: Answer): boolean {
  if (q.type === 'multiple_choice') return !a.choices?.length;
  if (a.mode === 'click') return !Object.keys(a.points ?? {}).length;
  return ![a.text, ...(a.entries ?? []), ...Object.values(a.texts ?? {})].some((t) => t?.trim());
}

/** Score a question must reach to leave a practice session. */
export const PASS = 0.75;
