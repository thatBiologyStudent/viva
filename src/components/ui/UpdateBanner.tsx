import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { openReleasePage, restartToUpdate, useUpdate } from '../../services/update';
import { Button, IconButton } from '.';

/** Appears only once there is something to do. The app does not restart by itself. */
export function UpdateBanner() {
  const u = useUpdate();
  const [hidden, setHidden] = useState<string>();
  if ((u.step !== 'ready' && u.step !== 'manual' && u.step !== 'installing') || hidden === u.version) return null;
  return (
    <div role="status" className="card fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+84px)] left-4 z-30 flex items-center gap-2 py-2 pr-2 pl-4 shadow-xl sm:left-auto sm:max-w-md">
      <Download size={18} className="shrink-0 text-pen" aria-hidden />
      <p className="mr-auto pr-2"><span className="font-semibold">Viva {u.version}</span> is {u.step === 'manual' ? 'available' : 'ready'}</p>
      {u.step === 'manual' ? <Button onClick={openReleasePage}>Download</Button> : <Button disabled={u.step === 'installing'} onClick={() => void restartToUpdate()}>{u.step === 'installing' ? 'Restarting…' : 'Restart now'}</Button>}
      <IconButton label="Later" onClick={() => setHidden(u.version)}><X size={18} /></IconButton>
    </div>
  );
}
