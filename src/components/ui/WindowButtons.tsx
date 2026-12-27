import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** Windows only: the window has no title bar of its own, so its three buttons are drawn here. The Mac keeps its own. */
export function WindowButtons() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    const win = getCurrentWindow();
    const read = () => void win.isMaximized().then(setMax);
    read();
    const stop = win.onResized(read);
    return () => void stop.then((f) => f());
  }, []);
  const button = 'flex h-14 w-11.5 items-center justify-center text-muted hover:bg-raised hover:text-ink';
  const icon = { width: 10, height: 10, viewBox: '0 0 10 10', fill: 'none', stroke: 'currentColor', 'aria-hidden': true } as const;
  return (
    <div className="fixed top-0 right-0 z-20 flex">
      <button type="button" tabIndex={-1} aria-label="Minimise" className={button} onClick={() => void getCurrentWindow().minimize()}><svg {...icon}><path d="M0 5.5h10" /></svg></button>
      <button type="button" tabIndex={-1} aria-label={max ? 'Restore' : 'Maximise'} className={button} onClick={() => void getCurrentWindow().toggleMaximize()}>
        <svg {...icon}><path d={max ? 'M.5 2.5h7v7h-7zM2.5 2.5v-2h7v7h-2' : 'M.5.5h9v9h-9z'} /></svg>
      </button>
      <button type="button" tabIndex={-1} aria-label="Close" className={`${button} hover:bg-[#c42b1c]! hover:text-white!`} onClick={() => void getCurrentWindow().close()}><svg {...icon}><path d="M.5.5l9 9M9.5.5l-9 9" /></svg></button>
    </div>
  );
}
