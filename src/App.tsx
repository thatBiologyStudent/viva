import { Component, useEffect, useState, type ReactNode } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useLiveQuery } from 'dexie-react-hooks';
import { getSettings } from './db';
import { useRoute } from './route';
import { AddDialog, WriteDialog } from './components/library/Add';
import { DeckPage } from './components/library/DeckPage';
import { Home } from './components/library/Home';
import { ImportDialog, pickFiles } from './components/library/Import';
import { Sidebar } from './components/library/Sidebar';
import { SubjectPage } from './components/library/SubjectPage';
import { Practice, type Scope } from './components/practice/Practice';
import { ExamPage, ResultPage } from './components/exam/ExamPage';
import { Editor } from './components/editor/Editor';
import { NewQuestion } from './components/editor/NewQuestion';
import { SettingsPage } from './components/settings/SettingsPage';
import { Button, Toaster } from './components/ui';
import { UpdateBanner } from './components/ui/UpdateBanner';
import { WindowButtons } from './components/ui/WindowButtons';

function useTheme() {
  const theme = useLiveQuery(() => getSettings().then((s) => s.theme), []);
  useEffect(() => {
    if (!theme) return;
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => (document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme);
    // The title bar follows too.
    if (isTauri()) void getCurrentWindow().setTheme(theme === 'system' ? null : theme).catch(() => undefined);
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

/** A mistake in one screen must not leave an empty window. Moving to another screen clears it. */
class Guard extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="mx-auto max-w-xl space-y-4 p-6 pt-16">
        <h1 className="text-2xl">This screen has a problem</h1>
        <p>Your questions and answers are saved.</p>
        <p className="text-sm break-words text-muted">{this.state.error.message}</p>
        <Button kind="primary" onClick={() => { location.hash = '#/'; location.reload(); }}>Back to the start</Button>
      </main>
    );
  }
}

export function App() {
  const { parts, query } = useRoute();
  const [files, setFiles] = useState<File[]>([]);
  const [adding, setAdding] = useState<false | 'files' | 'write'>(false);
  const [dragging, setDragging] = useState(false);
  useTheme();

  useEffect(() => {
    const has = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const over = (e: DragEvent) => has(e) && (e.preventDefault(), setDragging(true));
    const leave = (e: DragEvent) => !e.relatedTarget && setDragging(false);
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      setDragging(false);
      const list = [...e.dataTransfer!.files];
      if (list.length) (setAdding(false), setFiles(list));
    };
    addEventListener('dragover', over);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => (removeEventListener('dragover', over), removeEventListener('dragleave', leave), removeEventListener('drop', drop));
  }, []);

  const pick = () => void pickFiles().then((f) => f.length && setFiles(f));
  const [page, id = ''] = parts;
  const busy = page === 'practice' || page === 'exam';
  let view;
  if (page === 'subject') view = <SubjectPage key={id} id={id} onAdd={() => setAdding('files')} />;
  else if (page === 'new') view = <NewQuestion key={id} deckId={id} />;
  else if (page === 'deck') view = <DeckPage key={id} id={id} />;
  else if (page === 'edit') view = <Editor key={id} id={id} />;
  else if (page === 'exam') view = <ExamPage key={id} id={id} />;
  else if (page === 'result') view = <ResultPage key={id} id={id} />;
  else if (page === 'settings') view = <SettingsPage />;
  else if (page === 'practice') {
    const scope: Scope = { mode: query.get('mode') === 'weak' ? 'weak' : 'due' };
    for (const k of ['subject', 'deck', 'topic', 'question', 'past'] as const) if (query.has(k)) scope[k] = query.get(k)!;
    view = <Practice scope={scope} />;
  } else view = <Home onAdd={() => setAdding('files')} onWrite={() => setAdding('write')} onPick={pick} onFiles={setFiles} />;

  return (
    <>
      <div className="flex">
        {/* Nothing beside a question: answering needs the whole window and no distraction. */}
        {!busy && <Sidebar page={page} id={id} onAdd={() => setAdding('files')} />}
        <div className="min-w-0 flex-1"><Guard key={parts.join('/')}>{view}</Guard></div>
      </div>
      {adding === 'files' && <AddDialog onPick={pick} onWrite={() => setAdding('write')} onClose={() => setAdding(false)} />}
      {adding === 'write' && <WriteDialog subjectId={page === 'subject' ? id : undefined} onClose={() => setAdding(false)} />}
      {files.length > 0 && <ImportDialog files={files} onClose={() => setFiles([])} />}
      {dragging && <div className="pointer-events-none fixed inset-3 z-40 flex items-center justify-center rounded-2xl border-4 border-dashed border-pen bg-pen-soft/90 text-2xl font-bold text-pen">Drop to import</div>}
      {!busy && <UpdateBanner />}
      {document.documentElement.classList.contains('win-own') && <WindowButtons />}
      <Toaster />
    </>
  );
}
