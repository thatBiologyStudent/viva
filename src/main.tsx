import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';
import { removeUnusedImages } from './db/library';
import { gradePending } from './services/grading/grade';
import { installBackButton, installExternalLinks, installTauriFetch, markWindow } from './services/platform/tauri';
import { startSyncRuntime } from './services/sync/runtime';
import { startUpdateChecks } from './services/update';

installTauriFetch();
installExternalLinks();
installBackButton();
markWindow();
startUpdateChecks();
createRoot(document.getElementById('root')!).render(<App />);

void removeUnusedImages()
  .catch(() => undefined)
  .then(() => startSyncRuntime());

// Written answers left for later, here or on the phone. Fresh ones are left alone for a minute:
// someone may be looking at them and marking them right now.
let paused = 0;
setInterval(async () => {
  if (Date.now() < paused) return;
  const r = await gradePending((a) => Date.now() - a.at > 60_000).catch(() => ({ failed: 1 }));
  if (r.failed) paused = Date.now() + 10 * 60_000; // offline or signed out: do not keep trying
}, 30_000);
