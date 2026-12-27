import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { db } from '../../db';
import { deleteDeck } from '../../db/library';
import { Markdown } from '../ui/Markdown';
import { TYPE_LABELS } from '../../format/types';
import { go, href } from '../../route';
import { Button, Confirm, Field, Importance, LazyInput, percent, plural, Switch, toast } from '../ui';
import { Page } from '../ui/Page';
import { estimateMinutes } from '../../services/exam/exam';
import { Sources } from './Sources';
import { dayText, dueText, useLibrary } from './stats';

export function DeckPage({ id }: { id: string }) {
  const deck = useLiveQuery(async () => (await db.decks.get(id)) ?? null, [id]);
  const lib = useLibrary(deck?.subjectId ?? '-');
  const [removing, setRemoving] = useState(false);
  if (deck === null) return <Page title="Not found" back={[]}><p>This lecture no longer exists.</p></Page>;
  if (!deck || !lib) return <Page title="" back={[]}>{null}</Page>;
  const questions = lib.questions.filter((q) => q.deckId === id).sort((a, b) => a.order - b.order);
  const past = deck.kind === 'past_exam';
  const minutes = deck.minutes ?? lib.subjects.find((s) => s.id === deck.subjectId)?.profile?.duration_minutes ?? estimateMinutes(questions);
  const running = lib.drafts[0];
  const runsHere = running?.items.some((i) => questions.some((q) => q.id === i.questionId));
  // The whole exam in its own order, not a random selection.
  const take = async () => {
    if (running) {
      if (!runsHere) toast('You already have a mock exam open. Hand it in or discard it first.');
      return go(['exam', running.id]);
    }
    const draft = { id: crypto.randomUUID(), subjectId: deck.subjectId, startedAt: Date.now(), durationMinutes: minutes, items: questions.map((q) => ({ questionId: q.id, points: q.data.points })), answers: {}, flagged: [], position: 0 };
    await db.drafts.put(draft);
    go(['exam', draft.id]);
  };
  // Leave first, so that this page never shows itself as "Not found".
  const remove = () => {
    go(['subject', deck.subjectId], undefined, true);
    void deleteDeck(id).then(() => toast(`Deleted ${deck.title}`), (e) => toast(`Could not delete it: ${e instanceof Error ? e.message : e}`));
  };
  return (
    <Page title={deck.title} back={['subject', deck.subjectId]} actions={<Button kind={past ? 'plain' : 'primary'} disabled={!questions.length} onClick={() => go(['practice'], { deck: id })}>Practise</Button>}>
      <p className="mb-4 text-muted">
        {dayText(deck.lectureDate)}, {plural(questions.length, 'question')}
        {deck.sources?.length ? `. From: ${deck.sources.map((s) => s.name).join(', ')}` : ''}
        {past && <><br />Taken as an exam: {minutes} minutes, answers at the end.</>}
        {questions.length > 0 && <><br />Choose a question to answer just that one.</>}
      </p>
      {past && questions.length > 0 && <Button kind="primary" className="mb-5" onClick={() => void take()}>{runsHere ? 'Continue exam' : 'Take this exam'}</Button>}
      <ul className="card divide-y divide-line empty:hidden">
        {questions.map((q) => {
          const s = lib.states.get(q.id);
          return (
            <li key={q.id} className="flex items-start gap-1 pr-2 hover:bg-raised">
              <a href={href(['practice'], { deck: id, question: q.id, mode: 'weak' })} className="min-w-0 flex-1 py-3.5 pl-5">
                  <p className="line-clamp-2"><Markdown inline text={q.data.prompt} /></p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted">
                    <span>{TYPE_LABELS[q.type]}</span>
                    <Importance value={q.importance} reason={q.data.importance_reason} />
                    <span>{dueText(s)}</span>
                    {s?.lastScore != null && <span>Last score {percent(s.lastScore)}</span>}
                    {q.own ? <span>Written by you</span> : q.editedAt && <span>Edited</span>}
                  </p>
              </a>
              <a href={href(['edit', q.id])} aria-label="Edit this question" title="Edit this question" className="mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:text-ink"><Pencil size={17} /></a>
            </li>
          );
        })}
      </ul>
      <Button className="mt-4" kind={questions.length ? 'plain' : 'primary'} onClick={() => go(['new', id])}><Plus size={18} aria-hidden /> New question</Button>
      <Sources deckId={id} />
      {/* Files bring their own title and date; an import would undo a change here. */}
      {id.startsWith('own-') && (
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <Field label="Title"><LazyInput value={deck.title} onSave={(v) => v.trim() && void db.decks.update(id, { title: v.trim() })} /></Field>
          <Field label="Date"><input type="date" className="field" value={deck.lectureDate ?? ''} onChange={(e) => void db.decks.update(id, { lectureDate: e.target.value || undefined })} /></Field>
        </div>
      )}
      <div className="mt-8"><Switch label="This is a past exam" hint="Then it is listed under Past exams instead of Lectures." checked={past} onChange={(v) => void db.decks.update(id, { kind: v ? 'past_exam' : 'lecture' })} /></div>
      <Button kind="danger" className="mt-4" onClick={() => setRemoving(true)}><Trash2 size={18} aria-hidden /> {past ? 'Delete past exam' : 'Delete lecture'}</Button>
      {removing && (
        <Confirm danger title={`Delete ${deck.title}?`} action="Delete" onClose={() => setRemoving(false)} onConfirm={remove}>
          Its questions and your answers to them are removed, on synced devices too. {questions.some((q) => q.own) ? 'Questions you wrote yourself cannot be brought back.' : 'Importing the file again brings the questions back, but not your progress.'}
        </Confirm>
      )}
    </Page>
  );
}
