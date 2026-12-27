import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Settings as Gear } from 'lucide-react';
import { db } from '../../db';
import { href } from '../../route';
import { Button } from '../ui';
import { bySoonestExam, count, examText, todoShort, useLibrary } from './stats';

/** The subject a page belongs to, so the list shows where the student is. */
async function subjectOf(page: string | undefined, id: string): Promise<string | undefined> {
  if (page === 'subject') return id;
  if (page === 'deck' || page === 'new') return (await db.decks.get(id))?.subjectId;
  if (page === 'edit') return (await db.questions.get(id))?.subjectId;
  if (page === 'result') return (await db.exams.get(id))?.subjectId;
}

/** All subjects, always one click away. Only on wide windows; a phone has the start page for this. */
export function Sidebar({ page, id, onAdd }: { page?: string; id: string; onAdd: () => void }) {
  const lib = useLibrary();
  const current = useLiveQuery(() => subjectOf(page, id), [page, id]);
  if (!lib?.subjects.length) return null;
  const row = (on: boolean) => `block rounded-lg border-l-2 px-3 py-2.5 ${on ? 'border-pen bg-pen-soft' : 'border-transparent hover:bg-raised'}`;
  return (
    <nav aria-label="Subjects" className="hidden h-dvh w-68 shrink-0 flex-col border-r border-line bg-side lg:flex">
      <div data-tauri-drag-region="deep" className="side-top flex min-h-14 items-center border-b border-line select-none">
        <a href={href([])} draggable={false} className="flex items-center gap-3">
          <span aria-hidden className="size-7 bg-(image:--logo) bg-contain bg-center bg-no-repeat" />
          <span className="font-display text-xl font-semibold">Viva</span>
        </a>
      </div>
      <div className="p-3"><Button className="w-full" onClick={onAdd}><Plus size={18} aria-hidden /> Add questions</Button></div>
      <p className="flex justify-between px-4 pt-2 pb-1.5 text-sm text-muted"><span>Subjects</span><span>{lib.subjects.length}</span></p>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
        {bySoonestExam(lib.subjects).map((s) => (
          <li key={s.id}>
            <a href={href(['subject', s.id])} aria-current={s.id === current ? 'page' : undefined} className={row(s.id === current)}>
              <span className="block truncate font-semibold">{s.name}</span>
              <span className="block truncate text-sm text-muted">{[todoShort(count(lib.questions.filter((q) => q.subjectId === s.id), lib.states)), examText(s.examDate)].filter(Boolean).join(' · ')}</span>
            </a>
          </li>
        ))}
      </ul>
      <div className="border-t border-line p-2">
        <a href={href(['settings'])} aria-current={page === 'settings' ? 'page' : undefined} className={`${row(page === 'settings')} flex! items-center gap-2.5`}><Gear size={18} className="text-pen" aria-hidden /> Settings</a>
      </div>
    </nav>
  );
}
