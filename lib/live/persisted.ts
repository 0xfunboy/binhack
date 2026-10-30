import { getKnownLiveSnapshot } from '../known-baseline';
import { createLiveEngine } from './service';
import { createPersistentLiveStore } from './persistence';
import { readObservation, writeObservation } from './observations';
import { validateLiveSnapshot } from './snapshot-validation';
import { asRetainedLiveSnapshot, mergeLiveSnapshots, retainedFreshness } from './merge';
import { bounded, scheduleRefresh } from './background';
import { REFRESH_MS } from './utils';
import type { LiveSnapshot } from './types';

// Completed plain data may be reused across Worker requests. Promises, streams and I/O may not.
let completed: LiveSnapshot | null = null;
let publishedAt = 0;
let lastAttempt = 0;
function publish(value: LiveSnapshot, started: number) { if (started >= publishedAt) { completed = value; publishedAt = started; } }
export function peekPersistedLiveSnapshot(): LiveSnapshot {
  const value = completed || getKnownLiveSnapshot();
  if (Date.now() - Date.parse(value.fetchedAt) < REFRESH_MS && value.mode !== 'snapshot') return value;
  return { ...value, mode: value.mode === 'live' ? 'degraded' : value.mode,
    freshness: { ...retainedFreshness(value.observedAt, completed ? 'LAST_COMPLETED_SNAPSHOT_REFRESHING' : 'KNOWN_BASELINE_NOT_CURRENT'), state: completed ? 'retained' : 'baseline' },
    warnings: [...new Set([...value.warnings, completed ? 'LAST_COMPLETED_SNAPSHOT_RETAINED' : 'KNOWN_BASELINE_NOT_CURRENT'])] };
}
export async function refreshPersistedLiveSnapshot(): Promise<LiveSnapshot> {
  const started = Date.now(), deadline = started + 26_000;
  let previous = completed || getKnownLiveSnapshot(), revision: number | null = null, loaded = false;
  try {
    const saved = await readObservation('live', 'incident-v1', validateLiveSnapshot);
    loaded = true; revision = saved?.revision ?? null;
    if (saved) { const dated = asRetainedLiveSnapshot(saved.value); previous = Date.parse(previous.fetchedAt) > Date.parse(dated.fetchedAt) ? mergeLiveSnapshots(dated, previous) : mergeLiveSnapshots(previous, dated); publish(previous, started); }
  } catch { previous = { ...previous, warnings: [...new Set([...previous.warnings, 'LAST_GOOD_STORAGE_READ_UNAVAILABLE'])] }; }
  try {
    const engine = createLiveEngine(previous, createPersistentLiveStore());
    const next = await bounded(() => engine.getLiveSnapshot(), Math.max(100, deadline - Date.now() - 2300), 'LIVE_REFRESH_DEADLINE');
    if (Date.now() >= deadline) throw new Error('LIVE_REFRESH_DEADLINE');
    publish(next, started);
    if (loaded) {
      try { await writeObservation('live', 'incident-v1', next, revision); }
      catch { const retained = { ...next, warnings: [...new Set([...next.warnings, 'LAST_GOOD_STORAGE_SAVE_UNAVAILABLE'])] }; publish(retained, started); }
    }
    return completed || next;
  } catch {
    const retained = { ...previous, mode: 'degraded' as const, freshness: retainedFreshness(previous.observedAt, 'LIVE_REFRESH_UNAVAILABLE'),
      providers: [...previous.providers.filter(p => p.id !== 'live-refresh'), { id: 'live-refresh', state: 'unavailable' as const, checkedAt: new Date().toISOString(), latencyMs: Date.now() - started, error: 'LIVE_REFRESH_UNAVAILABLE', covers: ['new-provider-observations'] }],
      warnings: [...new Set([...previous.warnings, 'LIVE_REFRESH_UNAVAILABLE_LAST_GOOD_RETAINED'])] };
    publish(retained, started); return retained;
  }
}
export function requestLiveRefresh(): boolean {
  if (Date.now() - lastAttempt < REFRESH_MS) return false;
  const scheduled = scheduleRefresh('live:incident', refreshPersistedLiveSnapshot);
  if (scheduled) lastAttempt = Date.now(); return scheduled;
}
/** Respond immediately, then enrich known data inside this request's waitUntil context. */
export async function getPersistedLiveSnapshot(): Promise<LiveSnapshot> { requestLiveRefresh(); return peekPersistedLiveSnapshot(); }
