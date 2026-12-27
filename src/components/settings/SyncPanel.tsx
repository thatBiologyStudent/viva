import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw, Trash2 } from 'lucide-react';
import { db } from '../../db';
import { beginPairing, canHost, canSync, cancelPairing, findHosts, getSyncStatus, pairWithAddress, startHosting, stopHosting, subscribeSyncStatus, syncNow, type FoundHost } from '../../services/sync/runtime';
import { DEFAULT_SYNC_PORT, getSyncConfig, listPeers, removePeer, saveSyncConfig, type SyncConfig } from '../../services/sync/state';
import { Button, Confirm, Dialog, Field, IconButton, LazyInput, Switch, toast } from '../ui';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SyncPanel() {
  const status = useSyncExternalStore(subscribeSyncStatus, getSyncStatus);
  // The first read creates the config, which a live query may not do. So: create, then watch.
  useEffect(() => void getSyncConfig(db), []);
  const config = useLiveQuery(async () => (await db.syncMeta.get('config')) as unknown as SyncConfig | undefined, []);
  const peers = useLiveQuery(() => listPeers(db), []) ?? [];
  const [code, setCode] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [removing, setRemoving] = useState<{ deviceId: string; name: string } | null>(null);
  const hosts = peers.filter((p) => p.role === 'host');

  // The code disappears by itself once a device has used it.
  const known = peers.length;
  const [before, setBefore] = useState(0);
  useEffect(() => {
    if (code && known > before) {
      setCode(null);
      toast('Device added');
    }
  }, [code, known, before]);

  if (!config) return null;
  const host = async (on: boolean) => {
    try {
      if (on) await startHosting();
      else await stopHosting();
      await saveSyncConfig(db, { hostEnabled: on });
    } catch (e) {
      toast(message(e));
    }
  };

  return (
    <section>
      <h2 className="text-xl">Sync</h2>
      <p className="mt-1 text-muted">Over your own Wi-Fi, encrypted, without a cloud. One computer is the main device; the others connect to it while its app is open.</p>
      <div className="card mt-3 space-y-5 p-5">
        {!canSync() ? (
          <p>Sync works in the installed app, not in a browser.</p>
        ) : (
          <>
            <Field label="Name of this device"><LazyInput value={config.deviceName} onSave={(v) => v.trim() && void saveSyncConfig(db, { deviceName: v.trim() })} /></Field>
            {canHost() && hosts.length === 0 && (
              <Switch label="This is the main device" hint={status.hosting ? `Reachable at ${status.addresses.map((a) => `${a}:${status.hostPort}`).join(' or ') || 'no network'}` : 'Best on the computer you carry with you.'} checked={status.hosting} onChange={(v) => void host(v)} />
            )}
            {status.hosting && <Button kind="primary" onClick={() => (setBefore(known), void beginPairing().then(setCode))}>Add a device</Button>}
            {!status.hosting && hosts.length === 0 && <Button onClick={() => setJoining(true)}>Connect to the main device</Button>}
            {peers.length > 0 && (
              <ul className="divide-y divide-line">
                {peers.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{p.name}{p.role === 'host' && ' (main device)'}</p>
                      <p className="text-sm text-muted">{p.lastSync ? `Last sync ${new Date(p.lastSync).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}` : 'Not synced yet'}</p>
                    </div>
                    <IconButton label={`Disconnect ${p.name}`} onClick={() => setRemoving(p)}><Trash2 size={18} /></IconButton>
                  </li>
                ))}
              </ul>
            )}
            {hosts.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={status.phase === 'syncing'} onClick={() => void syncNow()}><RefreshCw size={18} className={status.phase === 'syncing' ? 'spin' : ''} aria-hidden /> Sync now</Button>
                <span role="status" className={status.phase === 'error' ? 'text-wrong' : 'text-muted'}>{status.message}</span>
              </div>
            )}
            {hosts.length > 0 && <Switch label="Sync automatically" checked={config.autoSync} onChange={(autoSync) => void saveSyncConfig(db, { autoSync })} />}
            <Switch label="Share API keys" hint="Turn it on here and on the other device. Otherwise each device keeps its own." checked={config.syncApiKeys} onChange={(syncApiKeys) => void saveSyncConfig(db, { syncApiKeys })} />
          </>
        )}
      </div>
      {code && (
        <Dialog title="Add a device" onClose={() => (setCode(null), void cancelPairing())}>
          <p>On the other device open Settings, choose “Connect to the main device” and enter this code. It works for 10 minutes.</p>
          <p className="my-6 text-center font-display text-5xl font-semibold tracking-[0.25em] tabular-nums">{code}</p>
          <p className="text-muted">Address, if it is not found: {status.addresses.map((a) => `${a}:${status.hostPort}`).join(' or ')}</p>
        </Dialog>
      )}
      {joining && <Join port={config.port} onClose={() => setJoining(false)} />}
      {removing && <Confirm title={`Disconnect ${removing.name}?`} action="Disconnect" onClose={() => setRemoving(null)} onConfirm={() => void removePeer(db, removing.deviceId)}>Nothing is deleted. To sync again, pair the devices again.</Confirm>}
    </section>
  );
}

function Join({ port, onClose }: { port: number; onClose: () => void }) {
  const [found, setFound] = useState<FoundHost[]>([]);
  const [searching, setSearching] = useState(true);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void findHosts(port, (h) => (setFound((f) => [...f, h]), setAddress((a) => a || h.address))).catch(() => undefined).finally(() => setSearching(false));
  }, [port]);
  const join = async () => {
    setBusy(true);
    setError('');
    try {
      const full = /:\d+$/.test(address.trim()) ? address.trim() : `${address.trim()}:${DEFAULT_SYNC_PORT}`;
      const peer = await pairWithAddress(full, code);
      toast(`Connected to ${peer.name}`);
      onClose();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };
  return (
    <Dialog title="Connect to the main device" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={busy || !address.trim() || code.replace(/\D/g, '').length !== 4} onClick={() => void join()}>Connect</Button></>}>
      <div className="space-y-5">
        <div role="status">
          {found.map((h) => (
            <label key={h.address} className="flex items-center gap-3 py-1.5">
              <input type="radio" name="host" className="size-4.5 accent-(--pen)" checked={address === h.address} onChange={() => setAddress(h.address)} />
              <span className="font-semibold">{h.name}</span><span className="text-muted">{h.address}</span>
            </label>
          ))}
          {searching ? <p className="text-muted">Looking on your network…</p> : !found.length && <p>No device found. Is the app open there, with “This is the main device” turned on? You can also type its address.</p>}
        </div>
        <Field label="Address"><input className="field" inputMode="url" autoCapitalize="off" autoCorrect="off" placeholder={`192.168.1.20:${port}`} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Field label="Code" hint="On the main device: Settings, Sync, “Add a device”."><input className="field max-w-40 text-2xl tracking-widest" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        {error && <p role="alert" className="text-wrong">{error}</p>}
      </div>
    </Dialog>
  );
}
