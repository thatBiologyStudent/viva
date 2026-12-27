import Dexie, { type Table } from 'dexie';
import type { DeckKind, ExamProfile, Question, QuestionType } from '../format/types';
import { defaultStore, SyncClock, type ClockStore } from '../services/sync/clock';
import { installSyncHooks, tagTransaction, type SyncStamp, type Tombstone } from '../services/sync/hooks';

export interface Subject extends SyncStamp {
  /** `s:<name in lower case>`, so two devices importing the same subject agree on it. */
  id: string;
  name: string;
  /** Names in imported files that belong here (after renaming or merging). */
  aliases: string[];
  /** YYYY-MM-DD */
  examDate?: string;
  /** Percent from which an answer is good enough and does not come back; 70 when unset. */
  goodEnough?: number;
  profile?: ExamProfile;
  createdAt: number;
}

export interface DeckRow extends SyncStamp {
  id: string;
  subjectId: string;
  title: string;
  kind?: DeckKind;
  /** Past exams: the time allowed. */
  minutes?: number;
  lectureDate?: string;
  language?: string;
  sources?: { kind: string; name: string }[];
  importedAt: number;
}

export interface SourceText {
  name: string;
  text: string;
}

/** What a deck's questions were written from. Kept apart from the deck, which is read all the time. */
export interface SourceRow extends SyncStamp {
  /** The deck's id. */
  id: string;
  files: SourceText[];
}

export interface QuestionRow extends SyncStamp {
  /** `<deck id>/<question id>` */
  id: string;
  deckId: string;
  subjectId: string;
  order: number;
  type: QuestionType;
  topic: string;
  importance: number;
  data: Question;
  /** Id in `mediaBlobs`. */
  imageId?: string;
  /** Changed in the app; a re-import keeps this version unless told otherwise. */
  editedAt?: number;
  /** Written in the app, so no file has it; importing one must not remove it. */
  own?: boolean;
}

/** What the student entered. Which field is used depends on the question type. */
export interface Answer {
  /** multiple_choice: chosen option indexes (into the deck's order). */
  choices?: number[];
  /** fill_gaps, image_label (type, word bank): text by gap or target id. */
  texts?: Record<string, string>;
  /** short_answer, long_answer; one entry per line for lists. */
  text?: string;
  entries?: string[];
  /** image_label (click): clicked point by target id, in fractions of the image. */
  points?: Record<string, [number, number]>;
  mode?: 'type' | 'word_bank' | 'click';
  /** Width divided by height of the image, needed to check clicks. */
  aspect?: number;
}

export type Mark = 'hit' | 'partial' | 'miss';

export interface Grade {
  by: 'app' | 'vibe' | 'api' | 'self';
  /** Written answers: one mark per key point. */
  marks?: Mark[];
  feedback?: string;
  /** Near misses the student settled: part id -> counts as right. */
  settled?: Record<string, boolean>;
  /** The student changed the result by hand. */
  overridden?: boolean;
}

export interface ChatTurn {
  by: 'me' | 'ai';
  text: string;
}

/** One answered question. Attempts are only ever added; the schedule is worked out from them. */
export interface Attempt extends SyncStamp {
  id: string;
  questionId: string;
  subjectId: string;
  at: number;
  /** 0 to 1; null while a written answer waits to be graded. */
  score: number | null;
  mode: 'practice' | 'exam';
  /** Practice session or exam id. */
  sessionId: string;
  /** False only for repeats within a session, which older versions had: only the first moves the long-term schedule. */
  counts: boolean;
  answer: Answer;
  grade?: Grade;
  /** What was asked about the correction, and the replies. */
  chat?: ChatTurn[];
}

export interface ExamItem {
  questionId: string;
  points: number;
}

export interface ExamRow extends SyncStamp {
  id: string;
  subjectId: string;
  startedAt: number;
  finishedAt: number;
  durationMinutes: number;
  items: ExamItem[];
}

/** A mock exam in progress. Stays on this device. */
export interface ExamDraft {
  id: string;
  subjectId: string;
  startedAt: number;
  durationMinutes: number;
  items: ExamItem[];
  answers: Record<string, Answer>;
  flagged: string[];
  position: number;
}

export interface MediaBlob extends SyncStamp {
  /** SHA-256 of the bytes. */
  id: string;
  blob: Blob;
  mime_type: string;
  created_at: number;
}

export interface Settings extends SyncStamp {
  id: 'app';
  /** `auto`: Vibe where it is installed, else the API, else the checklist. */
  grader: 'auto' | 'vibe' | 'api' | 'self';
  /** Empty: Vibe's own default. */
  vibeModel: string;
  vibeThinking: string;
  api: { kind: 'openai' | 'anthropic'; base_url: string; model: string; api_key: string };
  /** Questions per session; 0 means no limit. */
  sessionSize: number;
  theme: 'system' | 'light' | 'dark';
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'app',
  grader: 'auto',
  vibeModel: '',
  vibeThinking: '',
  api: { kind: 'openai', base_url: '', model: '', api_key: '' },
  sessionSize: 0,
  theme: 'dark',
};

export class VivaDatabase extends Dexie {
  subjects!: Table<Subject, string>;
  decks!: Table<DeckRow, string>;
  sources!: Table<SourceRow, string>;
  questions!: Table<QuestionRow, string>;
  attempts!: Table<Attempt, string>;
  exams!: Table<ExamRow, string>;
  drafts!: Table<ExamDraft, string>;
  mediaBlobs!: Table<MediaBlob, string>;
  settings!: Table<Settings, string>;
  tombstones!: Table<Tombstone, string>;
  /** This device's sync setup and paired devices; never synced. */
  syncMeta!: Table<{ id: string }, string>;

  readonly clock: SyncClock;
  private readonly changeListeners = new Set<() => void>();

  /** `name` and `clockStore` exist for tests that run two "devices" side by side. */
  constructor(name = 'viva', clockStore?: ClockStore) {
    super(name);
    this.clock = new SyncClock(name, clockStore ?? defaultStore());
    this.version(1).stores({
      subjects: 'id, seq',
      decks: 'id, subjectId, seq',
      questions: 'id, deckId, subjectId, imageId, seq',
      attempts: 'id, questionId, subjectId, sessionId, at, seq',
      exams: 'id, subjectId, seq',
      drafts: 'id, subjectId',
      mediaBlobs: 'id, seq',
      settings: 'id, seq',
      tombstones: 'key, seq',
      syncMeta: 'id',
    });
    this.version(2).stores({ sources: 'id, seq' });
    installSyncHooks(this, {
      clock: this.clock,
      tombstones: () => this.tombstones,
      onLocalChange: () => this.changeListeners.forEach((fn) => fn()),
    });
  }

  onLocalChange(fn: () => void): () => void {
    this.changeListeners.add(fn);
    return () => this.changeListeners.delete(fn);
  }

  /** Changes that stay on this device: deletes leave no tombstones. */
  quietly<T>(tables: Table[], fn: () => Promise<T>): Promise<T> {
    return this.transaction('rw', tables, async (tx) => {
      tagTransaction(tx, 'quiet');
      return fn();
    });
  }
}

export const db = new VivaDatabase();

export async function getSettings(target: VivaDatabase = db): Promise<Settings> {
  const saved = await target.settings.get('app');
  return { ...DEFAULT_SETTINGS, ...saved, api: { ...DEFAULT_SETTINGS.api, ...saved?.api } };
}

export async function saveSettings(patch: Partial<Settings>, target: VivaDatabase = db): Promise<void> {
  // Only the changed fields are stored, so a new device's defaults never override another's setup.
  if (await target.settings.get('app')) await target.settings.update('app', patch);
  else await target.settings.put({ ...patch, id: 'app' } as Settings);
}
