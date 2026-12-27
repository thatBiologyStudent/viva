import type { VivaDatabase } from '../../db';
import { mergeSettingsRows, SYNC_TABLES, tagTransaction, type SyncStamp, type SyncTable, type Tombstone } from './hooks';

/** One row (or one deletion) on the wire. Image bytes travel separately. */
export interface Change {
  t: SyncTable;
  id: string;
  hlc: string;
  origin: string;
  del?: true;
  row?: Record<string, unknown>;
}

export interface CollectOptions {
  /** Only changes with `seq` above this. */
  cursor: number;
  limit?: number;
  /** Skip rows written by this device (it already has them). */
  excludeOrigin?: string;
  /** Only rows written by this device. */
  onlyOrigin?: string;
  syncSettings: boolean;
  syncApiKeys: boolean;
}

export interface CollectResult {
  changes: Change[];
  /** Highest `seq` looked at; pass it back as the next cursor. */
  maxSeq: number;
  more: boolean;
}

type Row = Record<string, unknown> & SyncStamp & { id: string };

const SECRET_KEY = /^(api_?key|apiKey|token|bearer_token|secret)$/i;

/** Copy of settings with API keys blanked. */
export function stripSecrets<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripSecrets) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY.test(k) && typeof v === 'string' ? '' : stripSecrets(v);
    }
    return out as T;
  }
  return value;
}

/** Fill blank API keys in incoming settings from this device's own settings. */
export function keepLocalSecrets(incoming: unknown, local: unknown): unknown {
  if (Array.isArray(incoming) && Array.isArray(local)) {
    return incoming.map((item, i) => {
      const id = item && typeof item === 'object' ? (item as { id?: unknown }).id : undefined;
      const match =
        id !== undefined ? local.find((l) => l && typeof l === 'object' && (l as { id?: unknown }).id === id) : local[i];
      return keepLocalSecrets(item, match);
    });
  }
  if (incoming && typeof incoming === 'object' && local && typeof local === 'object') {
    const out: Record<string, unknown> = { ...(incoming as Record<string, unknown>) };
    const loc = local as Record<string, unknown>;
    for (const [k, v] of Object.entries(out)) {
      if (SECRET_KEY.test(k) && (v === '' || v === undefined) && typeof loc[k] === 'string') out[k] = loc[k];
      else out[k] = keepLocalSecrets(v, loc[k]);
    }
    for (const [k, v] of Object.entries(loc)) {
      if (SECRET_KEY.test(k) && !(k in out) && typeof v === 'string') out[k] = v;
    }
    return out;
  }
  return incoming;
}

function toWire(table: SyncTable, row: Row, opts: CollectOptions): Change {
  const { seq: _seq, ...rest } = row;
  let data: Record<string, unknown> = rest;
  if (table === 'mediaBlobs') {
    const { blob: _blob, ...meta } = data;
    data = meta;
  }
  if (table === 'settings' && !opts.syncApiKeys) data = stripSecrets(data);
  return { t: table, id: row.id, hlc: String(row.hlc ?? ''), origin: String(row.origin ?? ''), row: data };
}

/** Changes on this device since `cursor`, oldest first, at most `limit`. */
export async function collectChanges(db: VivaDatabase, opts: CollectOptions): Promise<CollectResult> {
  const limit = opts.limit ?? 400;
  const tables = SYNC_TABLES.filter((t) => t !== 'settings' || opts.syncSettings);
  type Item = { seq: number; change: Change };
  const items: Item[] = [];
  let more = false;

  for (const t of tables) {
    const rows = (await db
      .table(t)
      .where('seq')
      .above(opts.cursor)
      .limit(limit + 1)
      .toArray()) as Row[];
    if (rows.length > limit) more = true;
    for (const row of rows.slice(0, limit)) items.push({ seq: Number(row.seq), change: toWire(t, row, opts) });
  }
  const stones = (await db.tombstones.where('seq').above(opts.cursor).limit(limit + 1).toArray()).filter(
    (s) => tables.includes(s.table)
  );
  if (stones.length > limit) more = true;
  for (const s of stones.slice(0, limit)) {
    items.push({ seq: s.seq, change: { t: s.table, id: s.id, hlc: s.hlc, origin: s.origin, del: true } });
  }

  items.sort((a, b) => a.seq - b.seq);
  if (items.length > limit) {
    more = true;
    items.length = limit;
  }
  const maxSeq = items.length > 0 ? items[items.length - 1].seq : opts.cursor;

  // A row deleted and re-created (or the reverse) can appear twice: keep the newer version.
  const byKey = new Map<string, Change>();
  for (const { change } of items) {
    const key = `${change.t}:${change.id}`;
    const prev = byKey.get(key);
    if (!prev || change.hlc > prev.hlc) byKey.set(key, change);
  }
  const changes = [...byKey.values()].filter(
    (c) => (!opts.excludeOrigin || c.origin !== opts.excludeOrigin) && (!opts.onlyOrigin || c.origin === opts.onlyOrigin)
  );
  return { changes, maxSeq, more };
}

export interface ApplyOptions {
  syncSettings: boolean;
}

export interface ApplyResult {
  applied: number;
  /** Image ids this device does not have yet: fetch their bytes. */
  needBlobs: Change[];
}

export async function applyChanges(db: VivaDatabase, changes: Change[], opts: ApplyOptions): Promise<ApplyResult> {
  const result: ApplyResult = { applied: 0, needBlobs: [] };
  const tables = [...SYNC_TABLES.map((t) => db.table(t)), db.tombstones];
  const self = db.clock.deviceId;

  await db.transaction('rw', tables, async (tx) => {
    tagTransaction(tx, 'remote');
    for (const change of changes) {
      if (!SYNC_TABLES.includes(change.t) || !change.id || !change.hlc) continue;
      if (change.t === 'settings' && !opts.syncSettings) continue;
      const table = db.table(change.t);
      const key = `${change.t}:${change.id}`;
      const local = (await table.get(change.id)) as Row | undefined;
      const stone = await db.tombstones.get(key);
      const localHlc = [local?.hlc ?? '', stone?.hlc ?? ''].sort().pop() ?? '';

      if (change.hlc === localHlc) continue; // already have exactly this version
      db.clock.observe(change.hlc);

      if (change.t === 'settings' && local && change.row && !change.del) {
        // Settings merge field by field: only what the other device changed more recently wins.
        const incoming = { ...change.row, hlc: change.hlc, origin: change.origin };
        const { merged, localWon } = mergeSettingsRows(
          local,
          incoming,
          (a, b) => JSON.stringify(stripSecrets(a)) === JSON.stringify(stripSecrets(b))
        );
        const row = keepLocalSecrets({ ...merged, id: change.id }, local) as Record<string, unknown>;
        const newest = [String(local.hlc ?? ''), change.hlc].sort().pop()!;
        // Ours holds values the other device lacks: stamp it as a new local version so it goes back.
        row.hlc = localWon ? db.clock.tick() : newest;
        row.origin = localWon ? self : newest === change.hlc ? change.origin : local.origin;
        const { seq: _s, hlc: _h, origin: _o, ...before } = local;
        const { hlc: _h2, origin: _o2, ...after } = row;
        if (!localWon && JSON.stringify(before) === JSON.stringify(after) && row.hlc === local.hlc) continue;
        await table.put(row);
        result.applied++;
        continue;
      }

      if (change.hlc < localHlc) continue; // ours is newer

      if (change.del) {
        if (local) await table.delete(change.id);
        await db.tombstones.put({
          key,
          table: change.t,
          id: change.id,
          hlc: change.hlc,
          origin: change.origin,
          seq: db.clock.nextSeq(),
          deleted_at: Date.now(),
        } satisfies Tombstone);
        result.applied++;
        continue;
      }
      if (!change.row) continue;

      if (change.t === 'mediaBlobs') {
        // Images never change; fetch the bytes only when this device lacks them.
        if (local?.blob) {
          await table.update(change.id, { hlc: change.hlc, origin: change.origin });
        } else {
          result.needBlobs.push(change);
        }
        if (stone) await db.tombstones.delete(key);
        continue;
      }

      let row: Record<string, unknown> = { ...change.row, id: change.id, hlc: change.hlc, origin: change.origin };
      if (change.t === 'settings' && local) row = keepLocalSecrets(row, local) as Record<string, unknown>;
      delete row.seq;
      await table.put(row);
      if (stone) await db.tombstones.delete(key);
      result.applied++;
    }
  });
  return result;
}

/** Store image bytes fetched from the other device. */
export async function storeBlob(
  db: VivaDatabase,
  meta: Change,
  blob: Blob
): Promise<void> {
  await db.transaction('rw', [db.mediaBlobs, db.tombstones], async (tx) => {
    tagTransaction(tx, 'remote');
    const stone = await db.tombstones.get(`mediaBlobs:${meta.id}`);
    if (stone && stone.hlc > meta.hlc) return;
    await db.mediaBlobs.put({
      ...(meta.row as object),
      id: meta.id,
      blob,
      mime_type: String(meta.row?.mime_type ?? (blob.type || 'image/png')),
      created_at: Number(meta.row?.created_at ?? Date.now()),
      hlc: meta.hlc,
      origin: meta.origin,
    } as never);
  });
}
