import { Plus, Settings as Gear } from 'lucide-react';
import { go, href } from '../../route';
import { Button, Legend, Progress } from '../ui';
import { Page } from '../ui/Page';
import { AddSteps } from './Add';
import { bySoonestExam, count, examText, todoText, useLibrary } from './stats';

export function Home({ onAdd, onPick, onWrite, onFiles }: { onAdd: () => void; onPick: () => void; onWrite: () => void; onFiles: (f: File[]) => void }) {
  const lib = useLibrary();
  const rows = lib && bySoonestExam(lib.subjects).map((s) => ({ s, c: count(lib.questions.filter((q) => q.subjectId === s.id), lib.states) }));
  // One amber button: the subject with work to do whose exam comes first.
  const first = rows?.find(({ c }) => c.due || c.fresh || c.check)?.s.id;
  const example = async () => onFiles([new File([await (await fetch('/example.viva')).blob()], 'example.viva')]);

  return (
    <Page
      title={rows?.length ? 'My subjects' : 'Viva'}
      actions={
        <>
          {Boolean(rows?.length) && <Button className="lg:hidden" onClick={onAdd}><Plus size={18} aria-hidden /> Add questions</Button>}
          <a href={href(['settings'])} aria-label="Settings" title="Settings" className={`inline-flex size-11 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-ink ${rows?.length ? 'lg:hidden' : ''}`}><Gear size={21} /></a>
        </>
      }
    >
      {rows?.length === 0 && (
        <div className="mx-auto max-w-xl py-4">
          <div className="mb-6 flex items-center gap-4">
            <img src="/logo.svg" alt="" className="size-18 shrink-0" />
            <h2 className="text-2xl sm:text-3xl">Practise in the format of your exam</h2>
          </div>
          <AddSteps onPick={onPick} onWrite={onWrite} onExample={() => void example()} />
        </div>
      )}
      <ul className="space-y-3">
        {rows?.map(({ s, c }) => (
          <li key={s.id} className="card p-5">
            <a href={href(['subject', s.id])} className="block">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h2 className="text-xl">{s.name}</h2>
                {examText(s.examDate) && <span className="font-semibold text-pen">{examText(s.examDate)}</span>}
              </div>
              <p className="mt-0.5">{todoText(c)}</p>
              <div className="mt-3 mb-2"><Progress solid={c.solid} learning={c.learning} total={c.total} /></div>
              <Legend solid={c.solid} learning={c.learning} fresh={c.fresh} />
            </a>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button kind={s.id === first ? 'primary' : 'plain'} disabled={!c.total} onClick={() => go(['practice'], { subject: s.id })}>{c.due || c.fresh || c.check ? 'Practise' : 'Practise anyway'}</Button>
              <Button onClick={() => go(['subject', s.id])}>Open</Button>
            </div>
          </li>
        ))}
      </ul>
    </Page>
  );
}
