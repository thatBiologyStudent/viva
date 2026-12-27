import { useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { Update } from '@tauri-apps/plugin-updater';
import { isPhone, isTauriRuntime, platformFetch } from './platform/http';

const RELEASES = 'https://github.com/thatBiologyStudent/viva/releases/latest';
const EVERY = 6 * 60 * 60 * 1000;
const isMac = () => /Mac/i.test(navigator.userAgent);

/**
 * `ready`: downloaded and checked. On the Mac it is already in place and the next start uses it;
 * on Windows the installer runs when the student agrees, because it has to close the app.
 * `manual`: a phone, where only the system can install an app.
 */
export interface UpdateState {
  step: 'idle' | 'checking' | 'latest' | 'loading' | 'ready' | 'installing' | 'manual' | 'error';
  version?: string;
  error?: string;
}

let state: UpdateState = { step: 'idle' };
const subs = new Set<() => void>();
const set = (s: UpdateState) => ((state = s), subs.forEach((f) => f()));
export const useUpdate = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => state);

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

let update: Update | null = null;
let running = false;

/** Look for a new version and fetch it, without interrupting anything. */
export async function checkForUpdate(): Promise<void> {
  if (!isTauriRuntime() || running || state.step === 'ready' || state.step === 'installing') return;
  running = true;
  set({ step: 'checking' });
  try {
    if (isPhone()) {
      const res = await platformFetch(`${RELEASES}/download/latest.json`, { timeoutMs: 20_000 });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
      const { version } = (await res.json()) as { version: string };
      set(isNewer(version, __APP_VERSION__) ? { step: 'manual', version } : { step: 'latest' });
      return;
    }
    const { check } = await import('@tauri-apps/plugin-updater');
    update = await check({ timeout: 20_000 });
    if (!update) return set({ step: 'latest' });
    const version = update.version;
    set({ step: 'loading', version });
    // The updater refuses anything not signed with our key.
    await update.download();
    if (isMac()) await update.install();
    set({ step: 'ready', version });
  } catch (e) {
    set({ step: 'error', error: e instanceof Error ? e.message : String(e) });
  } finally {
    running = false;
  }
}

export async function restartToUpdate(): Promise<void> {
  const { version } = state;
  set({ step: 'installing', version });
  try {
    if (!isMac()) await update!.install(); // closes the app, installs and starts it again
    await invoke('restart');
  } catch (e) {
    set({ step: 'error', version, error: e instanceof Error ? e.message : String(e) });
  }
}

export const openReleasePage = () => void import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(RELEASES));

export function startUpdateChecks(): void {
  if (!isTauriRuntime()) return;
  setTimeout(() => void checkForUpdate(), 5000);
  setInterval(() => void checkForUpdate(), EVERY);
}
