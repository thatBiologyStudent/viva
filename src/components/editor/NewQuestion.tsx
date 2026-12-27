import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type QuestionRow } from '../../db';
import type { Question } from '../../format/types';
import { go } from '../../route';
import { Page } from '../ui/Page';
import { Form } from './Editor';

const base = { id: 'new', prompt: '', points: 1, importance: 3 };
const KINDS: { name: string; about: string; blank: () => Question }[] = [
  { name: 'Multiple choice', about: 'One or several right options', blank: () => ({ ...base, type: 'multiple_choice', options: Array.from({ length: 4 }, () => ({ text: '' })) }) },
  { name: 'Fill in the gaps', about: 'A text with missing words', blank: () => ({ ...base, type: 'fill_gaps', text: '', gaps: [] }) },
  { name: 'Term or name', about: 'A short answer that is right or wrong', blank: () => ({ ...base, type: 'short_answer', accepted: [''] }) },
  { name: 'Number', about: 'A value, with a unit and some tolerance if you like', blank: () => ({ ...base, type: 'short_answer', numeric: { value: NaN } }) },
  { name: 'Name several', about: '“Name three …”', blank: () => ({ ...base, type: 'short_answer', list: { items: [[''], [''], ['']], required: 3 } }) },
  { name: 'Label a picture', about: 'Your own picture, with markers to name', blank: () => ({ ...base, type: 'image_label', image: { file: '' }, targets: [], modes: ['word_bank', 'click', 'type'] }) },
  { name: 'Short explanation', about: 'One or two sentences, graded by key points', blank: () => ({ ...base, points: 2, type: 'short_answer', model_answer: '', key_points: [{ text: '', points: 1 }] }) },
  { name: 'Long answer', about: 'A longer text, graded by key points', blank: () => ({ ...base, points: 4, type: 'long_answer', model_answer: '', key_points: [{ text: '', points: 1 }, { text: '', points: 1 }] }) },
];

/** Write a question for a lecture. "Save and write another" stays here with the same type and topic. */
export function NewQuestion({ deckId }: { deckId: string }) {
  const deck = useLiveQuery(async () => (await db.decks.get(deckId)) ?? null, [deckId]);
  const [row, setRow] = useState<QuestionRow>();
  const [kind, setKind] = useState(KINDS[0]);
  const [n, setN] = useState(0);
  if (deck === null) return <Page title="Not found" back={[]}><p>This lecture no longer exists.</p></Page>;
  if (!deck) return <Page title="New question">{null}</Page>;
  const begin = (data: Question) => setRow({ id: '', deckId, subjectId: deck.subjectId, order: 0, type: data.type, topic: data.topic ?? '', importance: data.importance, data, own: true });
  if (row)
    return (
      <Form
        key={n}
        row={row}
        isNew
        onDone={(saved, again) => {
          if (!saved || !again) return saved ? go(['deck', deckId], undefined, true) : setRow(undefined);
          begin({ ...kind.blank(), topic: saved.topic });
          setN(n + 1);
        }}
      />
    );
  return (
    <Page narrow title="New question" back={['deck', deckId]}>
      <h2 className="text-xl">What kind of question?</h2>
      <p className="mb-4 text-muted">For {deck.title}.</p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {KINDS.map((k) => (
          <li key={k.name}>
            <button type="button" onClick={() => (setKind(k), begin(k.blank()))} className="card h-full w-full p-4 text-left hover:border-pen">
              <span className="block font-semibold">{k.name}</span>
              <span className="text-sm text-muted">{k.about}</span>
            </button>
          </li>
        ))}
      </ul>
    </Page>
  );
}
