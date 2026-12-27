import { Download, FileUp, Settings as Gear } from 'lucide-react';
import { go, href } from '../../route';
import { saveFile } from '../../services/platform/tauri';
import { Button, plural, Progress, toast } from '../ui';
import { Page } from '../ui/Page';
import { count, examText, useLibrary } from './stats';

export async function saveSkill() {
  try {
    const data = new Uint8Array(await (await fetch('/viva-deck.skill')).arrayBuffer());
    if (await saveFile('viva-deck.skill', data)) toast('Skill saved');
  } catch (e) {
    toast(`Could not save the skill: ${e instanceof Error ? e.message : e}`);
  }
}

export function Home({ onImport, onFiles }: { onImport: () => void; onFiles: (f: File[]) => void }) {
  const lib = useLibrary();
  const today = new Date().toLocaleDateString('sv');
  const rows = lib?.subjects
    .map((s) => ({ s, c: count(lib.questions.filter((q) => q.subjectId === s.id), lib.states) }))
    .sort((a, b) => {
      const key = (d?: string) => (d && d >= today ? d : '9999');
      return key(a.s.examDate).localeCompare(key(b.s.examDate)) || a.s.name.localeCompare(b.s.name);
    });
  const example = async () => onFiles([new File([await (await fetch('/example.viva')).blob()], 'example.viva')]);

  return (
    <Page
      title="Viva"
      actions={
        <>
          <Button onClick={onImport}><FileUp size={18} aria-hidden /> Import</Button>
          <a href={href(['settings'])} aria-label="Settings" title="Settings" className="inline-flex size-11 items-center justify-center rounded-lg text-muted hover:bg-pen-soft hover:text-ink"><Gear size={21} /></a>
        </>
      }
    >
      {rows?.length === 0 && (
        <div className="mx-auto max-w-xl py-6">
          <h2 className="text-3xl">Practise in the format of your exam</h2>
          <ol className="mt-6 space-y-5">
            <li>
              <h3>1. Give the skill to your AI</h3>
              <p className="mb-2 text-muted">It teaches Claude, Vibe or any tool that reads Claude skills how to write question files.</p>
              <Button onClick={() => void saveSkill()}><Download size={18} aria-hidden /> Save the skill</Button>
            </li>
            <li>
              <h3>2. Ask for questions</h3>
              <p className="text-muted">Hand over your summary and past exams. You get one .viva file per lecture.</p>
            </li>
            <li>
              <h3>3. Import the files</h3>
              <p className="mb-2 text-muted">Drop them anywhere in this window.</p>
              <div className="flex flex-wrap gap-2">
                <Button kind="primary" onClick={onImport}><FileUp size={18} aria-hidden /> Choose files</Button>
                <Button kind="quiet" onClick={() => void example()}>Try an example</Button>
              </div>
            </li>
          </ol>
        </div>
      )}
      <ul className="space-y-3">
        {rows?.map(({ s, c }) => (
          <li key={s.id} className="card flex flex-wrap items-center gap-x-6 gap-y-4 p-5">
            <a href={href(['subject', s.id])} className="min-w-0 flex-1 basis-64">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h2 className="text-xl">{s.name}</h2>
                {examText(s.examDate) && <span className="font-semibold text-pen">{examText(s.examDate)}</span>}
              </div>
              <div className="my-2.5"><Progress solid={c.solid} learning={c.learning} total={c.total} /></div>
              <p className="text-sm text-muted">{c.solid} of {plural(c.total, 'question')} solid, {c.due} due, {c.fresh} new</p>
            </a>
            <Button kind={c.due || c.fresh ? 'primary' : 'plain'} disabled={!c.total} onClick={() => go(['practice'], { subject: s.id })}>Practise</Button>
          </li>
        ))}
      </ul>
    </Page>
  );
}
