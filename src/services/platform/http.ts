export type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

let nativeFetch: FetchImpl | null = null;

/** In the app, requests go through the native HTTP plugin, which is not bound by browser CORS. */
export function registerPlatformFetch(impl: FetchImpl | null): void {
  nativeFetch = impl;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isPhone(): boolean {
  return typeof navigator !== 'undefined' && /android|iphone|ipad/i.test(navigator.userAgent);
}

export interface PlatformFetchOptions extends RequestInit {
  timeoutMs?: number;
}

export async function platformFetch(url: string, options: PlatformFetchOptions = {}): Promise<Response> {
  const { timeoutMs = 60_000, signal: outer, ...init } = options;
  const controller = new AbortController();
  const abort = () => controller.abort();
  outer?.addEventListener('abort', abort, { once: true });
  if (outer?.aborted) controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  try {
    const impl: FetchImpl = nativeFetch ?? ((u, i) => fetch(u, i));
    return await impl(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (outer?.aborted) throw err;
    if (controller.signal.aborted) throw new Error(`No answer from ${hostOf(url)} in time.`);
    throw new Error(`Could not reach ${hostOf(url)}. Check the address and your connection.`);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', abort);
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
