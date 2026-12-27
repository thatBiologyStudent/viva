import fs from 'node:fs';
import type { Deck } from '../src/format/types';

/** Broken variants of the example deck, each with the error codes both validators must report. */
export interface Case {
  name: string;
  deck: unknown;
  expect: string[];
}

export const EXAMPLE = new URL('../skill/viva-deck/example/', import.meta.url);
export const exampleDeck = (): Deck => JSON.parse(fs.readFileSync(new URL('deck.json', EXAMPLE), 'utf8'));

type Any = Record<string, any>;
const edit = (fn: (d: Any, q: (id: string) => Any) => void) => {
  const d = exampleDeck() as unknown as Any;
  fn(d, (id) => d.questions.find((q: Any) => q.id === id));
  return d;
};

export const cases: Case[] = [
  { name: 'example', deck: exampleDeck(), expect: [] },
  { name: 'not an object', deck: [], expect: ['format'] },
  { name: 'wrong header', deck: edit((d) => Object.assign(d, { format: 'x', version: 2, id: 'a b', subject: ' ' })), expect: ['format', 'version', 'id', 'subject'] },
  { name: 'version true', deck: edit((d) => (d.version = true)), expect: ['version'] },
  { name: 'missing title', deck: edit((d) => delete d.title), expect: ['title'] },
  { name: 'impossible date', deck: edit((d) => (d.lecture_date = '2026-02-30')), expect: ['lecture_date'] },
  { name: 'no date is only a warning', deck: edit((d) => delete d.lecture_date), expect: [] },
  { name: 'past exam without topics', deck: edit((d) => { d.kind = 'past_exam'; d.questions.forEach((q: Any) => delete q.topic); }), expect: [] },
  { name: 'unknown kind', deck: edit((d) => (d.kind = ['exam'])), expect: ['kind'] },
  { name: 'no questions', deck: edit((d) => (d.questions = [])), expect: ['questions_empty'] },
  { name: 'bad profile', deck: edit((d) => (d.exam_profile = { duration_minutes: 0, sections: [{ type: 'essay', count: 1 }] })), expect: ['exam_profile'] },
  { name: 'duplicate id', deck: edit((d, q) => (q('pump-ratio').id = 'krebs-site')), expect: ['q_id_duplicate'] },
  { name: 'unknown type', deck: edit((d, q) => (q('pump-ratio').type = 'essay')), expect: ['q_type'] },
  { name: 'bad basics', deck: edit((d, q) => Object.assign(q('pump-ratio'), { prompt: '', points: 0, importance: 2.5, source: { kind: 'web' } })), expect: ['q_prompt', 'q_points', 'q_importance', 'q_source'] },
  { name: 'whole float importance', deck: edit((d, q) => (q('pump-ratio').importance = 3.0)), expect: [] },
  { name: 'one option', deck: edit((d, q) => q('krebs-site').options.splice(1)), expect: ['options_count'] },
  { name: 'no correct option', deck: edit((d, q) => q('krebs-site').options.forEach((o: Any) => delete o.correct)), expect: ['options_correct'] },
  { name: 'gap not defined', deck: edit((d, q) => q('osmosis-gaps').gaps.pop()), expect: ['gaps_mismatch'] },
  { name: 'gap without answers', deck: edit((d, q) => (q('osmosis-gaps').gaps[0].accepted = [])), expect: ['gap_accepted'] },
  { name: 'no answer', deck: edit((d, q) => delete q('ribosome-term').accepted), expect: ['answer_missing'] },
  { name: 'two answer kinds', deck: edit((d, q) => (q('ribosome-term').numeric = { value: 1 })), expect: ['answer_conflict'] },
  { name: 'too many required', deck: edit((d, q) => (q('double-membrane').list.required = 9)), expect: ['list_required'] },
  { name: 'written without key points', deck: edit((d, q) => Object.assign(q('secretion-path'), { key_points: [], model_answer: '' })), expect: ['model_answer', 'key_points'] },
  { name: 'image missing', deck: edit((d, q) => (q('cell-parts').image.file = 'images/other.png')), expect: ['image_missing'] },
  { name: 'image path escapes', deck: edit((d, q) => (q('cell-parts').image.file = 'images/../secret.png')), expect: ['image_file'] },
  { name: 'pixel positions', deck: edit((d, q) => Object.assign(q('cell-parts').targets[0], { x: 480, y: 420 })), expect: ['target_position'] },
  { name: 'bad targets', deck: edit((d, q) => { const t = q('cell-parts').targets; t[1].id = 'nucleolus'; t[2].accepted = []; }), expect: ['target_id', 'target_accepted'] },
  { name: 'bad mode and mask', deck: edit((d, q) => { q('cell-parts').modes = ['drag']; q('cell-parts').image.masks[0].w = 0; }), expect: ['modes', 'mask'] },
];
