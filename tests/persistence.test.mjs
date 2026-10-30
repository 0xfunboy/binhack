import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const loadModule = name => import(pathToFileURL(`${process.env.LIVE_TEST_BUILD}/live/${name}.js`));
const { createD1LiveStore, LiveStoreSession } = await loadModule('storage');
const { validatePersistentState, retainNewestEvents } = await loadModule('state');
const service = await loadModule('service');
const { baseEvent, reconcileClaim } = await loadModule('ethereum');
const addressA = '0x' + '1'.repeat(40), addressB = '0x' + '2'.repeat(40), hash = '0x' + 'c'.repeat(64);
const event = (id, blockNumber) => ({ ...baseEvent(hash), id, from: addressA, to: addressB, wallet: addressA, blockNumber, amount: '1', rawAmount: '1000000000000000000', timestamp: '2026-10-30T06:00:00.000Z' });
const state = (checkpoint, events = []) => ({ version: 1, updatedAt: '2026-10-30T07:00:00.000Z', checkpoint, events, rejectedEvents: [], trackedWallets: [addressA] });
const firstMigration = await readFile(new URL('../drizzle/0000_fast_spencer_smythe.sql', import.meta.url), 'utf8');
const revisionMigration = await readFile(new URL('../drizzle/0001_live_state_revision.sql', import.meta.url), 'utf8');

function databaseFixture() {
  const sqlite = new DatabaseSync(':memory:'); sqlite.exec(firstMigration); sqlite.exec(revisionMigration);
  const db = { prepare(sql) { return { bind(...values) { return {
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async run() { const result = sqlite.prepare(sql).run(...values); return { success: true, meta: { changes: Number(result.changes) } }; },
  }; } }; } };
  return { sqlite, db, read: () => sqlite.prepare('SELECT * FROM live_monitor_state').get() };
}

test('D1 first-writer race fails explicitly instead of overwriting the winner', async () => {
  const { sqlite, db, read } = databaseFixture();
  try {
    const a = createD1LiveStore(() => db), b = createD1LiveStore(() => db);
    assert.equal(await a.load(), null); assert.equal(await b.load(), null);
    await a.save(state(100, [event('winner', 99)]));
    await assert.rejects(b.save(state(200, [event('loser', 199)])), /PERSISTENT_STATE_CONFLICT/);
    assert.equal(JSON.parse(read().state_json).events[0].id, 'winner');
    await assert.rejects(b.save(state(201)), /PERSISTENT_STATE_NOT_LOADED/);
  } finally { sqlite.close(); }
});

test('D1 revision CAS permits a reorg rewind and rejects a stale higher checkpoint', async () => {
  const { sqlite, db, read } = databaseFixture();
  try {
    const first = createD1LiveStore(() => db); await first.load(); await first.save(state(100, [event('orphan', 99)]));
    const current = createD1LiveStore(() => db), stale = createD1LiveStore(() => db);
    await current.load(); await stale.load();
    await current.save(state(70, [event('canonical', 69)]));
    assert.equal(JSON.parse(read().state_json).checkpoint, 70); assert.equal(read().revision, 1);
    await assert.rejects(stale.save({ ...state(110, [event('stale', 109)]), updatedAt: '2026-10-30T08:00:00.000Z' }), /PERSISTENT_STATE_CONFLICT/);
    const loaded = await stale.load(); assert.equal(loaded.checkpoint, 70); assert.equal(loaded.events[0].id, 'canonical');
    await stale.save(state(71, loaded.events)); assert.equal(read().revision, 2);
  } finally { sqlite.close(); }
});

test('revision migration preserves existing state and gives it a usable initial revision', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(firstMigration); sqlite.prepare('INSERT INTO live_monitor_state(id,state_json,observed_at) VALUES(?,?,?)').run('before', JSON.stringify(state(42)), 1);
    sqlite.exec(revisionMigration);
    const row = sqlite.prepare('SELECT revision,state_json FROM live_monitor_state WHERE id=?').get('before');
    assert.equal(row.revision, 0); assert.equal(JSON.parse(row.state_json).checkpoint, 42);
  } finally { sqlite.close(); }
});

test('shared load failure does not mark a session ready and a subsequent call retries', async () => {
  const session = new LiveStoreSession(); let calls = 0, restores = 0, rejectFirst;
  const store = { load: () => { calls++; return calls === 1 ? new Promise((_, reject) => { rejectFirst = reject; }) : Promise.resolve(state(12)); }, save: async () => {} };
  const first = session.ensureLoaded(store, () => restores++), concurrent = session.ensureLoaded(store, () => restores++);
  await Promise.resolve();
  assert.equal(calls, 1); rejectFirst(new Error('temporary read failure'));
  assert.equal((await first).ready, false); assert.equal((await concurrent).ready, false); assert.equal(restores, 0);
  assert.equal((await session.ensureLoaded(store, () => restores++)).ready, true); assert.equal(calls, 2); assert.equal(restores, 1);
  session.invalidate(); await session.ensureLoaded(store, () => restores++); assert.equal(calls, 3); assert.equal(restores, 2);
});

test('stored rows must have the complete shape and matching exact amount', () => {
  const valid = event('valid', 50);
  assert.equal(validatePersistentState(state(50, [valid])).events[0].amount, '1');
  for (const broken of [{ ...valid, asset: undefined }, { ...valid, amount: '2' }, { ...valid, decimals: -1 }, { ...valid, evidence: null }, { ...valid, blockNumber: -1 }]) assert.throws(() => validatePersistentState(state(50, [broken])), /PERSISTENT_STATE_INVALID/);
  const repaired = validatePersistentState(state(50, [{ ...valid, explorerUrl: 'javascript:alert(1)' }]));
  assert.equal(repaired.events[0].explorerUrl, `https://etherscan.io/tx/${hash}`);
});

test('the actual live smoke snapshot, historical null hashes, swaps and rejected claim persist successfully', async () => {
  const captured = JSON.parse(await readFile(new URL('./fixtures/live-persisted-v1.json', import.meta.url), 'utf8'));
  const normalized = validatePersistentState(captured);
  assert.equal(normalized.events.length, 12); assert.equal(normalized.rejectedEvents.length, 1);
  assert.equal(normalized.events.filter(e => e.blockHash === null).length, 5);
  assert.equal(normalized.events.filter(e => e.swap?.priceOrigin === 'reference-feed-price-estimate').length, 2);
  const { sqlite, db } = databaseFixture();
  try {
    const writer = createD1LiveStore(() => db); await writer.load(); await writer.save(captured);
    const reader = createD1LiveStore(() => db); const restored = await reader.load();
    assert.deepEqual(restored, normalized);
  } finally { sqlite.close(); }
});

test('chronological retention keeps newer blocks when older catch-up rows arrive last', () => {
  const retained = retainNewestEvents([event('newest', 500), event('middle', 400), event('late-backfill', 10)], 2);
  assert.deepEqual(retained.map(e => e.id), ['middle', 'newest']);
});

test('authoritative reload replaces orphaned local observations and permits a lower checkpoint', () => {
  service.restoreLiveState(state(100, [event('orphan-local', 99)]));
  assert.ok(service.exportLiveState().events.some(e => e.id === 'orphan-local'));
  service.restoreLiveState(state(70, [event('canonical-reload', 69)]));
  const result = service.exportLiveState();
  assert.equal(result.checkpoint, 70); assert.ok(!result.events.some(e => e.id === 'orphan-local')); assert.ok(result.events.some(e => e.id === 'canonical-reload'));
});

test('claim reconciliation requires contract identity in addition to the displayed symbol', () => {
  const proved = { ...event('actual-token', 50), asset: 'USDT', tokenAddress: '0xdac17f958d2ee523a2206206994597c13d831ec7' };
  const claim = { ...proved, id: 'different-token-claim', verification: 'source-reported', tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' };
  const result = reconcileClaim(claim, { events: [proved], nativeComplete: true, blockNumber: 50, blockHash: '0x' + 'd'.repeat(64), timestamp: proved.timestamp, warnings: [] });
  assert.equal(result.verification, 'rejected');
});

test('a failed initial persistence read cannot authorize a replacement snapshot write', async () => {
  const priorFetch = globalThis.fetch, priorNow = Date.now; let loads = 0, saves = 0;
  globalThis.fetch = async () => Response.json({ error: 'provider unavailable' }, { status: 503 });
  const store = { async load() { if (++loads === 1) throw new Error('D1 temporary failure'); return state(60, [event('retained', 59)]); }, async save(value) { saves++; validatePersistentState(value); } };
  try {
    service.configureLiveStore(store);
    const first = await service.getLiveSnapshot(); assert.equal(loads, 1); assert.equal(saves, 0); assert.ok(first.warnings.includes('PERSISTENT_HISTORY_LOAD_UNAVAILABLE'));
    Date.now = () => priorNow() + 30_000;
    const second = await service.getLiveSnapshot(); assert.equal(loads, 2); assert.equal(saves, 1); assert.ok(second.events.some(e => e.id === 'retained'));
  } finally { globalThis.fetch = priorFetch; Date.now = priorNow; }
});
