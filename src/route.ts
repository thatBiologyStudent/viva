import { useSyncExternalStore } from 'react';

/** Pages live in the address after `#`, so back buttons and gestures work everywhere. */
export interface Route {
  parts: string[];
  query: URLSearchParams;
}

const subscribe = (f: () => void) => (window.addEventListener('hashchange', f), () => window.removeEventListener('hashchange', f));

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const [path, query] = hash.replace(/^#\/?/, '').split('?');
  return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(query) };
}

export function href(parts: string[], query?: Record<string, string>): string {
  const q = query ? `?${new URLSearchParams(query)}` : '';
  return `#/${parts.map(encodeURIComponent).join('/')}${q}`;
}

export function go(parts: string[], query?: Record<string, string>, replace = false) {
  if (replace) location.replace(href(parts, query));
  else location.hash = href(parts, query);
}
