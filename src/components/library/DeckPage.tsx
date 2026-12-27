import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Trash2 } from 'lucide-react';
import { db } from '../../db';
import { deleteDeck } from '../../db/library';
import { TYPE_LABELS } from '../../format/types';
import { go, href } from '../../route';
import { Button, Confirm, Importance, percent, plural } from '../ui';
import { Page } from '../ui/Page';
import { dayText, dueText, useLibrary } from './stats';

export function DeckPage({ id }: { id: string }) {
  const deck = useLiveQuery(async () => (await db.decks.get(id)) ?? null, [id]);
  const lib = useLibrary(deck?.subjectId ?? '-');
  const [removing, setRemoving] = useState(false);
  if (deck === null) return <Page title="Not found" back={[]}><p>This lecture no longer exists.</p></Page>;
  if (!deck || !lib) return <Page title="" back={[]}>{null}</Page>;
  const questions = lib.questions.filter((q) => q.deckId === id).sort((a, b) => a.order - b.order);
  return (
    <Page title={deck.title} back={['subject', deck.subjectId]} actions={<Button kind="primary" onClick={() => go(['practice'], { deck: id })}>Practise</Button>}>
      <p className="mb-4 text-muted">
        {dayText(deck.lectureDate)}, {plural(questions.length, 'question')}
        {deck.sources?.length ? `. From: ${deck.sources.map((s) => s.name).join(', ')}` : ''}
      </p>
      <ul className="card divide-y divide-line">
        {questions.map((q) => {
          const s = lib.states.get(q.id);
          return (
            <li key={q.id}>
              <a href={href(['edit', q.id])} className="flex items-start gap-4 px-5 py-3.5 hover:bg-pen-soft">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2">{q.data.prompt}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted">
                    <span>{TYPE_LABELS[q.type]}</span>
                    <Importance value={q.importance} reason={q.data.importance_reason} />
                    <span>{dueText(s)}</span>
                    {s?.lastScore != null && <span>last {percent(s.lastScore)}</span>}
                    {q.editedAt && <span>edited</span>}
                  </p>
                </div>
                <Pencil size={17} className="mt-1 shrink-0 text-muted" aria-label="Edit" />
              </a>
            </li>
          );
        })}
      </ul>
      <Button kind="danger" className="mt-6" onClick={() => setRemoving(true)}><Trash2 size={18} aria-hidden /> Delete lecture</Button>
      {removing && (
        <Confirm danger title={`Delete ${deck.title}?`} action="Delete" onClose={() => setRemoving(false)} onConfirm={() => void deleteDeck(id).then(() => go(['subject', deck.subjectId], undefined, true))}>
          Its questions and your answers to them are removed, on synced devices too. Importing the file again brings the questions back, but not your progress.
        </Confirm>
      )}
    </Page>
  );
}
