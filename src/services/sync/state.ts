import type { VivaDatabase } from '../../db';
import { randomBytes, toBase64 } from './crypto';

/** This device's sync settings. Stored in `syncMeta`, never synced. */
export interface SyncConfig {
  id: 'config';
  deviceName: string;
  /** Desktop only: run the sync server so other devices can connect. */
  hostEnabled: boolean;
  port: number;
  /** Sync automatically (on start, on resume, every 30 s, and shortly after edits). */
  autoSync: boolean;
  /** Share the app's settings (grading, study defaults). */
  syncSettings: boolean;
  /** Also share provider API keys (off: each device keeps its own keys). */
  syncApiKeys: boolean;
  /** Changes when this device's data is reset or restored, so peers resend everything. */
  epoch: string;
}

export interface SyncPeer {
  id: string; // `peer:<deviceId>`
  deviceId: string;
  name: string;
  /** base64 shared secret from pairing. */
  secret: string;
  /** `host`: the device we sync to. `client`: a device that syncs to us. */
  role: 'host' | 'client';
  /** For a host: `ip:port` we last reached it at. */
  address?: string;
  /** For a host: its change cursor we have pulled up to. */
  pullCursor: number;
  /** For a host: our own change cursor we have pushed up to. */
  pushCursor: number;
  /** For a host: its epoch when we last synced. */
  hostEpoch?: string;
  lastSync?: number;
  lastError?: string;
  pairedAt: number;
}

export interface PairingState {
  id: 'pairing';
  code: string;
  expiresAt: number;
  failures: number;
}

export const DEFAULT_SYNC_PORT = 47421;

function defaultDeviceName(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/android/i.test(ua)) return 'Android phone';
  if (/windows/i.test(ua)) return 'Windows PC';
  if (/mac os/i.test(ua)) return 'Mac';
  return 'Viva device';
}

export function newEpoch(): string {
  return toBase64(randomBytes(9));
}

export async function getSyncConfig(db: VivaDatabase): Promise<SyncConfig> {
  const saved = (await db.syncMeta.get('config')) as Partial<SyncConfig> | undefined;
  const config: SyncConfig = {
    id: 'config',
    deviceName: defaultDeviceName(),
    hostEnabled: false,
    port: DEFAULT_SYNC_PORT,
    autoSync: true,
    syncSettings: true,
    syncApiKeys: false,
    epoch: '',
    ...saved,
  };
  if (!config.epoch) {
    config.epoch = newEpoch();
    await db.syncMeta.put(config as unknown as { id: string });
  }
  return config;
}

export async function saveSyncConfig(db: VivaDatabase, patch: Partial<Omit<SyncConfig, 'id'>>): Promise<SyncConfig> {
  const next = { ...(await getSyncConfig(db)), ...patch, id: 'config' as const };
  await db.syncMeta.put(next as unknown as { id: string });
  return next;
}

export async function listPeers(db: VivaDatabase): Promise<SyncPeer[]> {
  const rows = await db.syncMeta.where('id').startsWith('peer:').toArray();
  return rows as unknown as SyncPeer[];
}

export async function getPeer(db: VivaDatabase, deviceId: string): Promise<SyncPeer | undefined> {
  return (await db.syncMeta.get(`peer:${deviceId}`)) as unknown as SyncPeer | undefined;
}

export async function savePeer(db: VivaDatabase, peer: SyncPeer): Promise<void> {
  await db.syncMeta.put(peer as unknown as { id: string });
}

export async function updatePeer(db: VivaDatabase, deviceId: string, patch: Partial<SyncPeer>): Promise<void> {
  const peer = await getPeer(db, deviceId);
  if (peer) await savePeer(db, { ...peer, ...patch });
}

export async function removePeer(db: VivaDatabase, deviceId: string): Promise<void> {
  await db.syncMeta.delete(`peer:${deviceId}`);
}

/**
 * After this device's data was reset or restored: start every exchange from scratch, so this
 * device receives everything again and sends all of its data. A new epoch tells clients of
 * this device (when it hosts) to do the same.
 */
export async function resetSyncCursorsFor(db: VivaDatabase): Promise<void> {
  const peers = await listPeers(db);
  for (const p of peers) await savePeer(db, { ...p, pullCursor: 0, pushCursor: 0 });
  await saveSyncConfig(db, { epoch: newEpoch() });
}

