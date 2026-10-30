import type { LiveStore, PersistedLiveState } from './service';
import { LivePersistenceError, validatePersistentState } from './state';

const STATE_ID = 'binance-2026-10-29:ethereum:v1';
const MAX_BYTES = 1_700_000;
const size = (value: string) => new TextEncoder().encode(value).byteLength;

/** A revision compares the exact loaded state. Block height is not monotonic during a reorganization. */
export function createD1LiveStore(database: () => D1Database): LiveStore {
  let expectedRevision: number | null | undefined;
  return {
    async load() {
      expectedRevision = undefined;
      const row = await database().prepare('SELECT state_json, revision FROM live_monitor_state WHERE id = ?').bind(STATE_ID).first<{ state_json: string; revision: number }>();
      if (!row) { expectedRevision = null; return null; }
      if (!Number.isSafeInteger(row.revision) || row.revision < 0 || typeof row.state_json !== 'string' || size(row.state_json) > MAX_BYTES) throw new LivePersistenceError('PERSISTENT_STATE_INVALID');
      let raw: unknown;
      try { raw = JSON.parse(row.state_json); } catch { throw new LivePersistenceError('PERSISTENT_STATE_INVALID'); }
      const state = validatePersistentState(raw);
      expectedRevision = row.revision;
      return state;
    },
    async save(input: PersistedLiveState) {
      if (expectedRevision === undefined) throw new LivePersistenceError('PERSISTENT_STATE_NOT_LOADED');
      const safe = validatePersistentState(input);
      let value = JSON.stringify(safe);
      while (size(value) > MAX_BYTES && safe.events.length > 100) { safe.events = safe.events.slice(100); value = JSON.stringify(safe); }
      if (size(value) > MAX_BYTES) throw new LivePersistenceError('PERSISTENT_STATE_TOO_LARGE');
      const observedAt = Date.parse(safe.updatedAt), revision = expectedRevision;
      const result = revision === null
        ? await database().prepare('INSERT INTO live_monitor_state (id,state_json,observed_at,revision) VALUES (?,?,?,0) ON CONFLICT(id) DO NOTHING').bind(STATE_ID, value, observedAt).run()
        : await database().prepare('UPDATE live_monitor_state SET state_json = ?, observed_at = ?, revision = revision + 1 WHERE id = ? AND revision = ?').bind(value, observedAt, STATE_ID, revision).run();
      if (result.meta.changes !== 1) { expectedRevision = undefined; throw new LivePersistenceError('PERSISTENT_STATE_CONFLICT'); }
      expectedRevision = revision === null ? 0 : revision + 1;
    },
  };
}

/** Failed loads never authorize a replacement write. A conflict requires a fresh authoritative load. */
export class LiveStoreSession {
  private loaded = false;
  private loading: Promise<{ ready: boolean; error: string | null }> | null = null;
  invalidate() { this.loaded = false; }
  ensureLoaded(store: LiveStore, restore: (raw: unknown) => void) {
    if (this.loaded) return Promise.resolve({ ready: true, error: null });
    if (this.loading) return this.loading;
    this.loading = Promise.resolve().then(async () => {
      try { const raw = await store.load(); restore(raw); this.loaded = true; return { ready: true, error: null }; }
      catch (error) { this.loaded = false; return { ready: false, error: error instanceof LivePersistenceError ? error.code : 'PERSISTENT_HISTORY_LOAD_UNAVAILABLE' }; }
    }).finally(() => { this.loading = null; });
    return this.loading;
  }
}
