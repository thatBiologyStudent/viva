import { isPhone, isTauriRuntime } from '../platform/http';
import { AcpClient, type LineTransport, type VibeChoice, type VibeModels } from './acp';

/** Vibe runs as a program next to the app, so only on a computer. */
export const vibePossible = () => isTauriRuntime() && !isPhone();

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
}

let found: Promise<string | null> | null = null;

/** Path of `vibe-acp`, or null when it is not installed. */
export function findVibe(again = false): Promise<string | null> {
  if (!vibePossible()) return Promise.resolve(null);
  if (again) found = null;
  return (found ??= invoke<string | null>('vibe_find').catch(() => null));
}

let running: Promise<{ client: AcpClient; cwd: string }> | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;

async function launch() {
  const { listen } = await import('@tauri-apps/api/event');
  const lines: ((l: string) => void)[] = [];
  const exits: ((r: string) => void)[] = [];
  let runId = -1;
  const early: { run: number; line?: string; exit?: string }[] = [];
  const deliver = (e: { run: number; line?: string; exit?: string }) => {
    if (runId < 0) return void early.push(e);
    if (e.run !== runId) return;
    if (e.line !== undefined) lines.forEach((f) => f(e.line!));
    else {
      exits.forEach((f) => f(e.exit ?? ''));
      unlisten();
    }
  };
  const unlisten = await listen<{ run: number; line?: string; exit?: string }>('viva-vibe', (e) => deliver(e.payload));
  try {
    const { run, cwd } = await invoke<{ run: number; cwd: string }>('vibe_start');
    const transport: LineTransport = {
      send: (line) => invoke('vibe_send', { run, line }),
      onLine: (f) => void lines.push(f),
      onExit: (f) => void exits.push(f),
      stop: () => void invoke('vibe_stop', { run }).catch(() => undefined),
    };
    const client = new AcpClient(transport);
    runId = run;
    early.forEach(deliver);
    await client.start();
    return { client, cwd };
  } catch (e) {
    unlisten();
    throw e;
  }
}

/** One prompt at a time; the program is kept for a few minutes, then closed. */
let chain: Promise<unknown> = Promise.resolve();
function withVibe<T>(use: (client: AcpClient, cwd: string) => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    clearTimeout(idle);
    if (running && (await running.catch(() => null))?.client.closed !== false) running = null;
    running ??= launch();
    try {
      const { client, cwd } = await running;
      return await use(client, cwd);
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      if (/auth|sign.?in|log.?in|api.?key|credential/i.test(text)) throw new Error('Vibe is not signed in. Run "vibe" in a terminal once and sign in.');
      throw e instanceof Error ? e : new Error(text);
    } finally {
      idle = setTimeout(() => {
        void running?.then((r) => r.client.stop()).catch(() => undefined);
        running = null;
      }, 5 * 60_000);
    }
  });
  chain = run.catch(() => undefined);
  return run;
}

export const askVibe = (prompt: string, choice?: VibeChoice): Promise<string> => withVibe((client, cwd) => client.ask(cwd, prompt, choice));
export const vibeModels = (): Promise<VibeModels> => withVibe((client, cwd) => client.models(cwd));
