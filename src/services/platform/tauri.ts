import { isPhone, isTauriRuntime, registerPlatformFetch } from './http';

export function installTauriFetch(): void {
  if (!isTauriRuntime()) return;
  registerPlatformFetch(async (url, init) => (await import('@tauri-apps/plugin-http')).fetch(url, init));
}

/** Web links open in the system browser; inside the app they would replace it, with no way back. */
export function installExternalLinks(): void {
  if (!isTauriRuntime()) return;
  document.addEventListener(
    'click',
    (e) => {
      const link = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link) return;
      const url = new URL(link.href, location.href);
      if (url.origin === location.origin) return;
      e.preventDefault();
      if (/^https?:$/.test(url.protocol)) void import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(url.toString()));
    },
    true
  );
}

/** On computers the page's own top bar is the title bar. The styles leave room for the window's buttons. */
export function markWindow(): void {
  if (!isTauriRuntime() || isPhone()) return;
  document.documentElement.classList.add(/Mac/i.test(navigator.userAgent) ? 'win-mac' : 'win-own');
}

/** Android's back gesture: close an open dialog, else go back a page, else leave the app. */
export function installBackButton(): void {
  if (!isTauriRuntime() || !isPhone()) return;
  void import('@tauri-apps/api/app').then(({ onBackButtonPress, exit }) =>
    onBackButtonPress(() => {
      const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
      const top = dialogs[dialogs.length - 1];
      if (top) top.dispatchEvent(new Event('cancel', { cancelable: true }));
      else if (location.hash.length > 2) history.back();
      else void exit(0);
    })
  );
}

/** Save a file where the user chooses. Returns false when they cancel. */
export async function saveFile(name: string, bytes: Uint8Array): Promise<boolean> {
  if (isTauriRuntime()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: name });
    if (!path) return false;
    await (await import('@tauri-apps/plugin-fs')).writeFile(path, bytes);
    return true;
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}
