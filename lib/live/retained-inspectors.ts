import { getKnownLiveSnapshot, getKnownWalletSnapshot } from '../known-baseline';
import { isAddress, isHash } from '../chain/codec';
import { ChainError } from '../chain/rpc';
import { inspectWallet, decodeWalletCursor } from './wallet';
import { inspectTransaction } from './transaction';
import { readObservation, writeObservation } from './observations';
import { validateWalletSnapshot, validateTransactionSnapshot } from './snapshot-validation';
import { mergeTransactionSnapshots, mergeWalletSnapshots, retainedFreshness } from './merge';
import { bounded, scheduleRefresh } from './background';
import { isBtcAddress, isBtcHash, REFRESH_MS } from './utils';
import type { TransactionSnapshot, WalletSnapshot } from './types';

const wallets = new Map<string, WalletSnapshot>(), transactions = new Map<string, TransactionSnapshot>();
const attempts = new Map<string, number>();
const put = <T extends { fetchedAt: string }>(map: Map<string, T>, key: string, value: T) => { const current = map.get(key); if (current && Date.parse(current.fetchedAt) > Date.parse(value.fetchedAt)) return; map.set(key, value); while (map.size > 100) map.delete(map.keys().next().value!); };
async function cursorKey(cursor: string | null) { if (!cursor) return 'first'; const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cursor))); return [...bytes].map(b => b.toString(16).padStart(2, '0')).join(''); }
function due(key: string) { return Date.now() - (attempts.get(key) || 0) >= REFRESH_MS; }
function attempted(key: string) { attempts.set(key, Date.now()); if (attempts.size > 200) attempts.delete(attempts.keys().next().value!); }
const retainedWallet = (value: WalletSnapshot, reason: string): WalletSnapshot => ({ ...value, mode: 'degraded', freshness: retainedFreshness(value.observedAt, reason), warnings: [...new Set([...value.warnings, reason])] });
const retainedTx = (value: TransactionSnapshot, reason: string): TransactionSnapshot => ({ ...value, mode: 'degraded', freshness: retainedFreshness(value.observedAt, reason), warnings: [...new Set([...value.warnings, reason])] });
function knownTransaction(chain: string, hash: string): TransactionSnapshot | null {
  const known = getKnownLiveSnapshot(), events = [...known.events, ...(known.secondary.bitcoin?.events || [])].filter(e => e.chain === chain && e.txHash.toLowerCase() === hash);
  const rejectedEvents = known.rejectedEvents.filter(e => e.chain === chain && e.txHash.toLowerCase() === hash);
  if (!events.length && !rejectedEvents.length) return null;
  return { mode: 'snapshot', chain: chain as TransactionSnapshot['chain'], txHash: hash, fetchedAt: known.fetchedAt, observedAt: events[0]?.timestamp || null, events, rejectedEvents,
    providers: [{ id: 'known-baseline', state: 'cached', checkedAt: known.fetchedAt, latencyMs: 0, error: null, covers: ['previously-recorded-transaction-evidence'] }], warnings: ['KNOWN_BASELINE_NOT_CURRENT'],
    verification: events.some(e => e.verification === 'verified') ? 'verified' : 'source-reported', explorerUrl: chain === 'bitcoin' ? `https://mempool.space/tx/${hash}` : `https://etherscan.io/tx/${hash}` };
}
export async function getRetainedWalletSnapshot(params: URLSearchParams): Promise<WalletSnapshot> {
  const chain = params.get('chain') || 'ethereum', rawAddress = params.get('address') || '', cursor = params.get('cursor');
  if (chain === 'ethereum' ? !isAddress(rawAddress) : chain === 'bitcoin' ? !isBtcAddress(rawAddress) : true) throw new ChainError('INVALID_CHAIN_OR_ADDRESS', 400);
  const address = chain === 'ethereum' ? rawAddress.toLowerCase() : rawAddress;
  if (cursor) { if (chain === 'ethereum') decodeWalletCursor(cursor, address); else if (!isBtcHash(cursor)) throw new ChainError('INVALID_BITCOIN_CURSOR', 400); }
  const page = await cursorKey(cursor), key = `${chain}:${address}:${page}`;
  const query = new URLSearchParams(params); query.set('address', address);
  const initial = wallets.get(key) || (!cursor ? getKnownWalletSnapshot(chain, address) : null);
  const refresh = async (): Promise<WalletSnapshot> => {
    const started = Date.now(); let previous = wallets.get(key) || initial, revision: number | null = null, loaded = false;
    try { const saved = await readObservation('wallet', key, validateWalletSnapshot); loaded = true; revision = saved?.revision ?? null; if (saved) previous = previous && Date.parse(previous.fetchedAt) > Date.parse(saved.value.fetchedAt) ? mergeWalletSnapshots(saved.value, previous) : mergeWalletSnapshots(previous, saved.value); if (previous) put(wallets, key, previous); } catch { /* Preserve the known observation; failed reads never authorize overwrites. */ }
    try {
      const next = mergeWalletSnapshots(previous, await bounded(() => inspectWallet(query, previous), 23_000, 'WALLET_REFRESH_DEADLINE'));
      if (Date.now() - started > 25_000) return previous ? retainedWallet(previous, 'WALLET_REFRESH_UNAVAILABLE_LAST_GOOD_RETAINED') : next;
      put(wallets, key, next);
      if (loaded) try { await writeObservation('wallet', key, next, revision); } catch { next.warnings = [...new Set([...next.warnings, 'LAST_GOOD_STORAGE_SAVE_UNAVAILABLE'])]; }
      return next;
    } catch (error) { if (previous) { const value = retainedWallet(previous, 'WALLET_REFRESH_UNAVAILABLE_LAST_GOOD_RETAINED'); put(wallets, key, value); return value; } throw error; }
  };
  if (initial) {
    if (due(`wallet:${key}`) && scheduleRefresh(`wallet:${key}`, refresh)) attempted(`wallet:${key}`);
    return Date.now() - Date.parse(initial.fetchedAt) < REFRESH_MS ? initial : retainedWallet(initial, 'LAST_KNOWN_WALLET_REFRESHING');
  }
  // Arbitrary never-seen addresses have no invented baseline; await this request's own bounded read.
  attempted(`wallet:${key}`); return bounded(refresh, 26_000, 'WALLET_READ_TIMEOUT');
}
export async function getRetainedTransactionSnapshot(params: URLSearchParams): Promise<TransactionSnapshot> {
  const chain = params.get('chain') || 'ethereum', hash = (params.get('hash') || '').toLowerCase();
  if (chain === 'ethereum' ? !isHash(hash) : chain === 'bitcoin' ? !isBtcHash(hash) : true) throw new ChainError('INVALID_TRANSACTION_HASH_OR_CHAIN', 400);
  const subject = params.get('address'); if (subject && !isAddress(subject)) throw new ChainError('INVALID_ADDRESS', 400);
  const key = `${chain}:${hash}:${subject?.toLowerCase() || 'all'}`, initial = transactions.get(key) || knownTransaction(chain, hash);
  const query = new URLSearchParams(params); query.set('hash', hash);
  const refresh = async (): Promise<TransactionSnapshot> => {
    let previous = transactions.get(key) || initial, revision: number | null = null, loaded = false;
    try { const saved = await readObservation('transaction', key, validateTransactionSnapshot); loaded = true; revision = saved?.revision ?? null; if (saved) previous = previous && Date.parse(previous.fetchedAt) > Date.parse(saved.value.fetchedAt) ? mergeTransactionSnapshots(saved.value, previous) : mergeTransactionSnapshots(previous, saved.value); if (previous) put(transactions, key, previous); } catch { /* No write after a failed authoritative read. */ }
    try { const next = mergeTransactionSnapshots(previous, await bounded(() => inspectTransaction(query), 22_000, 'TRANSACTION_REFRESH_DEADLINE')); put(transactions, key, next);
      if (loaded) try { await writeObservation('transaction', key, next, revision); } catch { next.warnings = [...new Set([...next.warnings, 'LAST_GOOD_STORAGE_SAVE_UNAVAILABLE'])]; } return next;
    } catch (error) { if (previous) { const value = retainedTx(previous, 'TRANSACTION_REFRESH_UNAVAILABLE_LAST_GOOD_RETAINED'); put(transactions, key, value); return value; } throw error; }
  };
  if (initial) { if (due(`transaction:${key}`) && scheduleRefresh(`transaction:${key}`, refresh)) attempted(`transaction:${key}`); return Date.now() - Date.parse(initial.fetchedAt) < REFRESH_MS ? initial : retainedTx(initial, 'LAST_KNOWN_TRANSACTION_REFRESHING'); }
  attempted(`transaction:${key}`); return bounded(refresh, 26_000, 'TRANSACTION_READ_TIMEOUT');
}
