import {
  DECK_KINDS,
  FORMAT_VERSION,
  gapIds,
  LABEL_MODES,
  QUESTION_TYPES,
  SOURCE_KINDS,
  type Deck,
  type ExamProfile,
  type Question,
} from './types';

/**
 * Checks a deck. skill/viva-deck/scripts/viva.py does the same checks with the same codes;
 * tests/format-parity.test.ts keeps the two in step.
 */
export interface Issue {
  level: 'error' | 'warning';
  code: string;
  /** Where, e.g. `questions[3] (q-mitosis)`. */
  where: string;
  message: string;
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const inUnit = (v: unknown) => isNum(v) && v >= 0 && v <= 1;
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(isText);
const IMAGE_FILE = /^images\/[^/\\]+\.(png|jpe?g|webp)$/i;
const ID = /^[^\s/]{1,120}$/;

const COMMON = ['id', 'type', 'prompt', 'topic', 'points', 'importance', 'importance_reason', 'source', 'image', 'explanation'];
const FIELDS: Record<string, string[]> = {
  multiple_choice: ['options', 'shuffle'],
  fill_gaps: ['text', 'gaps', 'word_bank', 'distractors'],
  short_answer: ['accepted', 'numeric', 'list', 'key_points', 'model_answer'],
  long_answer: ['key_points', 'model_answer'],
  image_label: ['targets', 'modes', 'distractors'],
};

export function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** `images`: the image files present; leave out when unknown. */
export function validateDeck(raw: unknown, images?: Iterable<string>): { issues: Issue[]; deck: Deck | null } {
  const issues: Issue[] = [];
  const err = (code: string, where: string, message: string) => issues.push({ level: 'error', code, where, message });
  const warn = (code: string, where: string, message: string) => issues.push({ level: 'warning', code, where, message });

  if (!isObj(raw)) {
    err('format', 'deck', 'deck.json must contain one JSON object.');
    return { issues, deck: null };
  }
  if (raw.format !== 'viva') err('format', 'deck', '"format" must be "viva".');
  if (raw.version !== FORMAT_VERSION) err('version', 'deck', `"version" must be ${FORMAT_VERSION}.`);
  if (typeof raw.id !== 'string' || !ID.test(raw.id)) err('id', 'deck', '"id" must be a short text without spaces or slashes.');
  if (!isText(raw.subject)) err('subject', 'deck', '"subject" is missing.');
  if (!isText(raw.title)) err('title', 'deck', '"title" is missing.');
  if (raw.kind !== undefined && !DECK_KINDS.includes(raw.kind as never)) err('kind', 'deck', `"kind" must be one of: ${DECK_KINDS.join(', ')}.`);
  if (raw.lecture_date === undefined) warn('lecture_date_missing', 'deck', '"lecture_date" is missing, so the app cannot sort this file by date.');
  else if (!isDate(raw.lecture_date)) err('lecture_date', 'deck', '"lecture_date" must be a real date like 2026-11-03.');
  if (raw.exam_profile !== undefined) checkProfile(raw.exam_profile, err);

  if (!Array.isArray(raw.questions) || raw.questions.length === 0) {
    err('questions_empty', 'deck', '"questions" must be a list with at least one question.');
  } else {
    const present = images ? new Set(images) : null;
    const seen = new Set<string>();
    raw.questions.forEach((q, i) => {
      const where = `questions[${i}]${isObj(q) && isText(q.id) ? ` (${q.id})` : ''}`;
      checkQuestion(q, where, seen, present, err, warn);
    });
  }
  const ok = !issues.some((i) => i.level === 'error');
  return { issues, deck: ok ? (raw as unknown as Deck) : null };
}

type Report = (code: string, where: string, message: string) => void;

function checkProfile(p: unknown, err: Report) {
  const bad = (m: string) => err('exam_profile', 'exam_profile', m);
  if (!isObj(p)) return bad('"exam_profile" must be an object.');
  if (!isNum(p.duration_minutes) || p.duration_minutes <= 0) bad('"duration_minutes" must be a positive number.');
  if (!Array.isArray(p.sections) || p.sections.length === 0) return bad('"sections" must be a list with at least one section.');
  for (const s of p.sections) {
    if (!isObj(s) || !QUESTION_TYPES.includes(s.type as never)) bad(`Each section needs a "type": ${QUESTION_TYPES.join(', ')}.`);
    else if (!Number.isInteger(s.count) || (s.count as number) < 1) bad('Each section needs a "count" of 1 or more.');
    else if (s.points_each !== undefined && (!isNum(s.points_each) || s.points_each <= 0)) bad('"points_each" must be a positive number.');
  }
}

function checkQuestion(q: unknown, where: string, seen: Set<string>, images: Set<string> | null, err: Report, warn: Report) {
  if (!isObj(q)) return err('q_type', where, 'A question must be an object.');
  if (typeof q.id !== 'string' || !ID.test(q.id)) err('q_id', where, '"id" must be a short text without spaces or slashes.');
  else if (seen.has(q.id)) err('q_id_duplicate', where, `The id "${q.id}" is used twice.`);
  else seen.add(q.id);

  const type = q.type as string;
  if (!QUESTION_TYPES.includes(type as never)) return err('q_type', where, `"type" must be one of: ${QUESTION_TYPES.join(', ')}.`);
  if (!isText(q.prompt)) err('q_prompt', where, '"prompt" is missing.');
  if (!isNum(q.points) || q.points <= 0) err('q_points', where, '"points" must be a positive number.');
  if (!Number.isInteger(q.importance) || (q.importance as number) < 1 || (q.importance as number) > 5)
    err('q_importance', where, '"importance" must be a whole number from 1 to 5.');
  if (q.source !== undefined && (!isObj(q.source) || !SOURCE_KINDS.includes(q.source.kind as never)))
    err('q_source', where, `"source.kind" must be one of: ${SOURCE_KINDS.join(', ')}.`);
  for (const k of Object.keys(q)) {
    if (!COMMON.includes(k) && !FIELDS[type].includes(k)) warn('unknown_field', where, `"${k}" is not a field of ${type} and is ignored.`);
  }
  if (!isText(q.explanation)) warn('explanation_missing', where, 'No "explanation" to show after answering.');

  if (q.image !== undefined) checkImage(q.image, where, images, err);

  switch (type) {
    case 'multiple_choice': {
      if (!Array.isArray(q.options) || q.options.length < 2) return err('options_count', where, '"options" needs at least two entries.');
      if (!q.options.every((o) => isObj(o) && isText(o.text))) return err('options_text', where, 'Every option needs a "text".');
      if (!q.options.some((o) => (o as Obj).correct === true)) err('options_correct', where, 'No option is marked "correct": true.');
      return;
    }
    case 'fill_gaps': {
      if (!isText(q.text)) return err('gaps_mismatch', where, '"text" with {{gap}} markers is missing.');
      const gaps = Array.isArray(q.gaps) ? q.gaps : [];
      const inText = gapIds(q.text);
      const defined = gaps.map((g) => (isObj(g) ? String(g.id) : ''));
      if (inText.length === 0 || [...inText].sort().join('\n') !== [...defined].sort().join('\n') || new Set(inText).size !== inText.length)
        err('gaps_mismatch', where, `The markers in "text" (${inText.join(', ') || 'none'}) and the ids in "gaps" (${defined.join(', ') || 'none'}) must match one to one.`);
      for (const g of gaps) {
        if (!isObj(g) || (!isTextList(g.accepted) && !isNumeric(g.numeric)))
          err('gap_accepted', where, `Gap "${isObj(g) ? g.id : '?'}" needs "accepted" answers or a "numeric" answer.`);
      }
      return;
    }
    case 'short_answer': {
      const kinds = ['accepted', 'numeric', 'list', 'key_points'].filter((k) => q[k] !== undefined);
      if (kinds.length === 0) return err('answer_missing', where, 'Needs one of "accepted", "numeric", "list" or "key_points".');
      if (kinds.length > 1) return err('answer_conflict', where, `Use only one of: ${kinds.join(', ')}.`);
      if (kinds[0] === 'accepted' && !isTextList(q.accepted)) err('answer_missing', where, '"accepted" must be a list of texts.');
      if (kinds[0] === 'numeric' && !isNumeric(q.numeric)) err('answer_missing', where, '"numeric" needs a number as "value".');
      if (kinds[0] === 'list') {
        const l = q.list;
        const items = isObj(l) && Array.isArray(l.items) ? l.items : [];
        if (!isObj(l) || items.length === 0 || !items.every(isTextList)) err('answer_missing', where, '"list.items" must be a list of lists of accepted texts.');
        else if (!Number.isInteger(l.required) || (l.required as number) < 1 || (l.required as number) > items.length)
          err('list_required', where, '"list.required" must be between 1 and the number of items.');
      }
      if (kinds[0] === 'key_points') checkWritten(q, where, err);
      return;
    }
    case 'long_answer':
      return checkWritten(q, where, err);
    case 'image_label': {
      if (q.image === undefined) err('image_file', where, 'An image question needs an "image".');
      if (!Array.isArray(q.modes) || q.modes.length === 0 || !q.modes.every((m) => LABEL_MODES.includes(m as never)))
        err('modes', where, `"modes" must list one or more of: ${LABEL_MODES.join(', ')}.`);
      if (!Array.isArray(q.targets) || q.targets.length === 0) return err('targets_empty', where, '"targets" needs at least one entry.');
      const ids = new Set<string>();
      for (const t of q.targets) {
        if (!isObj(t) || !isText(t.id) || ids.has(t.id)) {
          err('target_id', where, 'Every target needs its own "id".');
          continue;
        }
        ids.add(t.id);
        const polygonOk =
          t.polygon === undefined ||
          (Array.isArray(t.polygon) && t.polygon.length >= 3 && t.polygon.every((p) => Array.isArray(p) && p.length === 2 && p.every(inUnit)));
        const radiusOk = t.radius === undefined || (isNum(t.radius) && t.radius > 0 && t.radius <= 0.5);
        if (!inUnit(t.x) || !inUnit(t.y) || !polygonOk || !radiusOk)
          err('target_position', where, `Target "${t.id}": positions are fractions of the image size, from 0 to 1.`);
        if (!isTextList(t.accepted)) err('target_accepted', where, `Target "${t.id}" needs "accepted" names.`);
      }
    }
  }
}

function isNumeric(v: unknown): boolean {
  return isObj(v) && isNum(v.value) && (v.tolerance === undefined || (isNum(v.tolerance) && v.tolerance >= 0));
}

function checkWritten(q: Obj, where: string, err: Report) {
  if (!isText(q.model_answer)) err('model_answer', where, '"model_answer" is missing.');
  const kp = q.key_points;
  if (!Array.isArray(kp) || kp.length === 0 || !kp.every((k) => isObj(k) && isText(k.text) && isNum(k.points) && k.points > 0))
    err('key_points', where, '"key_points" must be a list of { "text", "points" } with points above 0.');
}

function checkImage(img: unknown, where: string, images: Set<string> | null, err: Report) {
  if (!isObj(img) || typeof img.file !== 'string' || !IMAGE_FILE.test(img.file))
    return err('image_file', where, '"image.file" must look like images/name.png (png, jpg or webp).');
  if (images && !images.has(img.file)) err('image_missing', where, `${img.file} is not in the file.`);
  if (img.masks !== undefined) {
    const ok =
      Array.isArray(img.masks) &&
      img.masks.every((m) => isObj(m) && inUnit(m.x) && inUnit(m.y) && isNum(m.w) && isNum(m.h) && m.w > 0 && m.h > 0 && m.w <= 1 && m.h <= 1);
    if (!ok) err('mask', where, 'Masks need x, y, w and h as fractions of the image size.');
  }
}

/** Problems of a single question, for the editor. */
export function validateQuestion(q: Question): Issue[] {
  const probe = { format: 'viva', version: FORMAT_VERSION, id: 'x', subject: 'x', title: 'x', lecture_date: '2026-01-01', questions: [q] };
  return validateDeck(probe).issues.filter((i) => i.level === 'error');
}

export function validProfile(p: ExamProfile): boolean {
  let ok = true;
  checkProfile(p, () => (ok = false));
  return ok;
}

/** Text to paste back to the AI that wrote the file. */
export function issuesForAi(fileName: string, issues: Issue[]): string {
  return [`The Viva app found problems in ${fileName}. Please fix them and pack the file again:`, '', ...issues.map((i) => `- [${i.level}] ${i.where}: ${i.message}`)].join('\n');
}
