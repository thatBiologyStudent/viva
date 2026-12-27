import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { db } from '../../db';
import { importDeck, matchSubject, previewImport, type ImportPreview } from '../../db/library';
import { readDeckFile } from '../../format/read';
import { TYPE_LABELS, type QuestionType } from '../../format/types';
import { issuesForAi } from '../../format/validate';
import { go } from '../../route';
import { Button, Dialog, plural, Switch, toast } from '../ui';

export function pickFiles(decks = true): Promise<File[]> {
  return new Promise((resolve) => {
    // No `accept`: phones grey out file types they do not know, like .viva.
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: decks });
    if (!decks) input.accept = 'image/*';
    input.style.display = 'none';
    const done = (f: File[]) => (input.remove(), resolve(f));
    input.addEventListener('change', () => done([...(input.files ?? [])]));
    input.addEventListener('cancel', () => done([]));
    document.body.appendChild(input);
    input.click();
  });
}

export function ImportDialog({ files, onClose }: { files: File[]; onClose: () => void }) {
  const [previews, setPreviews] = useState<ImportPreview[]>();
  const [targets, setTargets] = useState<Record<number, string>>({});
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);
  /** By position in the list: files already imported, and why others were not. */
  const [done] = useState(() => new Set<number>());
  const [failed, setFailed] = useState<Record<number, string>>({});
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];

  useEffect(() => {
    let live = true;
    void Promise.all(files.map(async (f) => previewImport(await readDeckFile(f.name, new Uint8Array(await f.arrayBuffer()))))).then((p) => live && setPreviews(p));
    return () => void (live = false);
  }, [files]);

  const good = previews?.filter((p, i) => p.file.deck && !done.has(i)) ?? [];
  const run = async () => {
    setBusy(true);
    const touched = new Set<string>();
    const bad: typeof failed = {};
    // One bad file must not keep the others out.
    for (const [i, p] of previews!.entries()) {
      if (!p.file.deck || done.has(i)) continue;
      try {
        touched.add(await importDeck(p.file, { subjectId: targets[i] || undefined, overwriteEdited: overwrite }));
        done.add(i);
      } catch (e) {
        bad[i] = e instanceof Error ? e.message : String(e);
      }
    }
    if (done.size) toast(`Imported ${plural(done.size, 'file')}`);
    if (Object.keys(bad).length) {
      setFailed(bad);
      setBusy(false);
      return;
    }
    onClose();
    if (touched.size === 1) go(['subject', [...touched][0]]);
  };

  return (
    <Dialog
      wide
      title={`Import ${plural(files.length, 'file')}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{done.size ? 'Close' : 'Cancel'}</Button>
          <Button kind="primary" disabled={!good.length || busy} onClick={() => void run()}>{busy ? 'Importing…' : good.length ? `Import ${plural(good.reduce((n, p) => n + p.file.deck!.questions.length, 0), 'question')}` : 'Import'}</Button>
        </>
      }
    >
      {!previews && <p className="text-muted">Reading files…</p>}
      <ul className="space-y-5">
        {previews?.map((p, i) => {
          const { deck, issues, fileName } = p.file;
          const errors = issues.filter((x) => x.level === 'error');
          const kinds = new Map<QuestionType, number>();
          deck?.questions.forEach((q) => kinds.set(q.type, (kinds.get(q.type) ?? 0) + 1));
          const match = deck && matchSubject(deck.subject, subjects);
          return (
            <li key={i} className="space-y-3 border-b border-line pb-5 last:border-0 last:pb-0">
              <div className="flex gap-3">
                {deck ? <CircleCheck className="mt-0.5 shrink-0 text-good" size={20} aria-label="Ready" /> : <CircleAlert className="mt-0.5 shrink-0 text-wrong" size={20} aria-label="Has errors" />}
                <div className="min-w-0">
                  <h3 className="break-words">{deck?.title ?? fileName}</h3>
                  {deck ? (
                    <p className="text-sm text-muted">
                      {[deck.kind === 'past_exam' && 'Past exam', deck.lecture_date, ...[...kinds].map(([t, n]) => `${n} ${TYPE_LABELS[t].toLowerCase()}`)].filter(Boolean).join(', ')}
                    </p>
                  ) : (
                    <p className="text-sm text-muted">This file has {plural(errors.length, 'error')} and cannot be imported.</p>
                  )}
                </div>
              </div>
              {Boolean(p.file.sources?.length) && <p className="text-sm text-muted">With source text: {p.file.sources!.map((s) => s.name).join(', ')}</p>}
              {done.has(i) && <p className="text-sm text-good">Imported.</p>}
              {failed[i] && <p className="text-sm text-wrong">Not imported: {failed[i]}</p>}
              {p.existing && !done.has(i) && (
                <p className="rounded-lg bg-pen-soft p-3 text-sm">
                  Updates a file you already have: {p.added} new, {p.changed} changed, {p.removed} removed. Your progress is kept.
                  {p.editedConflicts > 0 && ` ${plural(p.editedConflicts, 'question')} you edited will stay as you left ${p.editedConflicts === 1 ? 'it' : 'them'}, unless you choose otherwise below.`}
                </p>
              )}
              {deck && !done.has(i) && (
                <label className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold">Subject</span>
                  <select className="field w-auto! max-w-full" value={targets[i] ?? match?.id ?? ''} onChange={(e) => setTargets({ ...targets, [i]: e.target.value })}>
                    {!match && <option value="">{deck.subject} (new)</option>}
                    {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              )}
              {issues.length > 0 && (
                <details open={!deck} className="text-sm">
                  <summary className="font-semibold">{errors.length ? plural(errors.length, 'error') : ''}{errors.length && issues.length > errors.length ? ', ' : ''}{issues.length > errors.length ? plural(issues.length - errors.length, 'note') : ''}</summary>
                  <ul className="my-2 max-h-48 space-y-1 overflow-y-auto">
                    {issues.map((x, k) => <li key={k} className={x.level === 'error' ? 'text-wrong' : 'text-muted'}>{x.where}: {x.message}</li>)}
                  </ul>
                  <Button onClick={() => void navigator.clipboard.writeText(issuesForAi(fileName, issues)).then(() => toast('Copied. Paste it to the AI that wrote the file.'))}>Copy problems for the AI</Button>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      {previews?.some((p) => p.editedConflicts > 0) && <div className="mt-4"><Switch label="Replace questions I edited" hint="Your changes to them are lost." checked={overwrite} onChange={setOverwrite} /></div>}
    </Dialog>
  );
}
