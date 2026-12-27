/** The `.viva` file format, version 1. Described for AIs in skill/viva-deck/references/format.md. */

export const FORMAT_VERSION = 1;

export const QUESTION_TYPES = ['multiple_choice', 'fill_gaps', 'short_answer', 'long_answer', 'image_label'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const LABEL_MODES = ['type', 'word_bank', 'click'] as const;
export type LabelMode = (typeof LABEL_MODES)[number];

export const SOURCE_KINDS = ['past_exam', 'summary', 'slides', 'other'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** What a file holds. A past exam covers many topics, so it is not filed as a lecture. */
export const DECK_KINDS = ['lecture', 'past_exam'] as const;
export type DeckKind = (typeof DECK_KINDS)[number];

/** Rectangle covering part of an image, in fractions of its width and height (0 to 1). */
export interface Mask {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface QuestionImage {
  /** `images/name.png` inside the file. */
  file: string;
  alt?: string;
  masks?: Mask[];
}

export interface NumericAnswer {
  value: number;
  /** Allowed distance from `value`, in the same unit. */
  tolerance?: number;
  unit?: string;
}

interface QuestionBase {
  /** Unique within the deck and stable across revisions. */
  id: string;
  prompt: string;
  topic?: string;
  points: number;
  /** 5 = almost certain to be asked. */
  importance: number;
  importance_reason?: string;
  source?: { kind: SourceKind; ref?: string };
  image?: QuestionImage;
  explanation?: string;
}

export interface ChoiceOption {
  text: string;
  correct?: boolean;
  why?: string;
}

export interface MultipleChoice extends QuestionBase {
  type: 'multiple_choice';
  options: ChoiceOption[];
  /** Set to false when the order matters ("all of the above"). */
  shuffle?: boolean;
}

export interface Gap {
  id: string;
  accepted?: string[];
  numeric?: NumericAnswer;
}

export interface FillGaps extends QuestionBase {
  type: 'fill_gaps';
  /** Markdown with `{{id}}` where a gap goes. */
  text: string;
  gaps: Gap[];
  /** Show the answers (and `distractors`) as words to pick from. */
  word_bank?: boolean;
  distractors?: string[];
}

export interface KeyPoint {
  text: string;
  points: number;
}

export interface ShortAnswer extends QuestionBase {
  type: 'short_answer';
  /** Definitive answers. Exactly one of `accepted`, `numeric`, `list` or `key_points`. */
  accepted?: string[];
  numeric?: NumericAnswer;
  /** "Name three...": each item is a list of accepted spellings. */
  list?: { items: string[][]; required: number };
  /** An explanation in the student's own words, graded by AI or by the student. */
  key_points?: KeyPoint[];
  model_answer?: string;
}

export interface LongAnswer extends QuestionBase {
  type: 'long_answer';
  model_answer: string;
  key_points: KeyPoint[];
}

export interface LabelTarget {
  id: string;
  /** Marker position in fractions of the image size. */
  x: number;
  y: number;
  accepted: string[];
  /** Clickable circle, as a fraction of the image width. Default 0.05. */
  radius?: number;
  /** Clickable outline instead of a circle. */
  polygon?: [number, number][];
}

export interface ImageLabel extends QuestionBase {
  type: 'image_label';
  image: QuestionImage;
  targets: LabelTarget[];
  modes: LabelMode[];
  distractors?: string[];
}

export type Question = MultipleChoice | FillGaps | ShortAnswer | LongAnswer | ImageLabel;

export interface ExamSection {
  type: QuestionType;
  count: number;
  points_each?: number;
}

export interface ExamProfile {
  duration_minutes: number;
  sections: ExamSection[];
}

export interface Deck {
  format: 'viva';
  version: number;
  id: string;
  subject: string;
  title: string;
  /** Default: lecture. */
  kind?: DeckKind;
  /** YYYY-MM-DD; for a past exam the day it was held. */
  lecture_date?: string;
  language?: string;
  sources?: { kind: SourceKind; name: string }[];
  exam_profile?: ExamProfile;
  questions: Question[];
}

export const TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Multiple choice',
  fill_gaps: 'Fill in the gaps',
  short_answer: 'Short answer',
  long_answer: 'Long answer',
  image_label: 'Label the image',
};

/** Free text that no program can check: needs an AI or the student's own judgement. */
export function isWritten(q: Question): q is LongAnswer | (ShortAnswer & { key_points: KeyPoint[] }) {
  return q.type === 'long_answer' || (q.type === 'short_answer' && Boolean(q.key_points?.length));
}

export const GAP_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g;

export function gapIds(text: string): string[] {
  return [...text.matchAll(GAP_PATTERN)].map((m) => m[1]);
}
