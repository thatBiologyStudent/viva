import { db, getSettings, type Attempt, type Grade, type QuestionRow, type Settings, type VivaDatabase } from '../../db';
import { isWritten } from '../../format/types';
import { scoreMarks } from '../scoring/score';
import type { VibeChoice } from './acp';
import { apiReady, askApi } from './api';
import { gradingPrompt, parseGrade } from './prompt';
import { askVibe, findVibe } from './vibe';

export type AiGrader = 'vibe' | 'api';

export interface Asker {
  vibe: (prompt: string, choice: VibeChoice) => Promise<string>;
  api: (settings: Settings, prompt: string, structured?: boolean) => Promise<string>;
}
export const realAsker: Asker = { vibe: askVibe, api: (s, p, structured) => askApi(s.api, p, structured) };

/** Which AI grades on this device now, or null for the checklist. */
export async function currentGrader(settings?: Settings): Promise<AiGrader | null> {
  const s = settings ?? (await getSettings());
  if (s.grader === 'self') return null;
  if (s.grader !== 'api' && (await findVibe())) return 'vibe';
  if (s.grader !== 'vibe' && apiReady(s.api)) return 'api';
  return null;
}

/** Grade a written answer with an AI. Refuses anything the app can check by itself. */
export async function gradeWithAi(row: QuestionRow, text: string, grader: AiGrader, language?: string, settings?: Settings, ask: Asker = realAsker): Promise<{ score: number; grade: Grade }> {
  const q = row.data;
  if (!isWritten(q)) throw new Error('This question has a definitive answer and is never sent to an AI.');
  const points = q.key_points;
  if (!text.trim()) return { score: 0, grade: { by: 'app', marks: points.map(() => 'miss' as const) } };
  const prompt = gradingPrompt({ prompt: q.prompt, modelAnswer: q.model_answer ?? '', keyPoints: points, answer: text, language });
  const s = settings ?? (await getSettings());
  const once = () => (grader === 'vibe' ? ask.vibe(prompt, { model: s.vibeModel, thinking: s.vibeThinking }) : ask.api(s, prompt));
  let result;
  try {
    result = parseGrade(await once(), points.length);
  } catch (e) {
    // One more try when only the shape of the reply was wrong.
    if (!(e instanceof Error && e.message.includes('usable grade'))) throw e;
    result = parseGrade(await once(), points.length);
  }
  return { score: scoreMarks(points, result.marks), grade: { by: grader, marks: result.marks, feedback: result.feedback } };
}

let grading: Promise<GradeRun> | null = null;
export interface GradeRun {
  done: number;
  failed: number;
  error?: string;
}

/** Grade every waiting answer (from a mock exam, or left for later on the phone). */
export function gradePending(filter: (a: Attempt) => boolean = () => true, target: VivaDatabase = db, ask: Asker = realAsker, grader?: AiGrader): Promise<GradeRun> {
  const run = (grading ?? Promise.resolve()).then(async (): Promise<GradeRun> => {
    const out: GradeRun = { done: 0, failed: 0 };
    const settings = await getSettings(target);
    const using = grader ?? (await currentGrader(settings));
    if (!using) return out;
    const waiting = await target.attempts.filter((a) => a.score === null && filter(a)).toArray();
    for (const a of waiting) {
      const row = await target.questions.get(a.questionId);
      if (!row || !isWritten(row.data)) continue;
      const deck = await target.decks.get(row.deckId);
      try {
        const { score, grade } = await gradeWithAi(row, a.answer.text ?? '', using, deck?.language, settings, ask);
        // It may have been graded by hand, or on another device, in the meantime.
        if ((await target.attempts.get(a.id))?.score === null) await target.attempts.update(a.id, { score, grade });
        out.done++;
      } catch (e) {
        out.failed++;
        out.error = e instanceof Error ? e.message : String(e);
        if (out.failed >= 2) break; // offline or signed out: no point in trying the rest
      }
    }
    return out;
  });
  grading = run.catch(() => ({ done: 0, failed: 0 }));
  return run;
}
