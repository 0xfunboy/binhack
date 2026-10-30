import { decimal, isAddress, isHash } from '../chain/codec';
import { record } from './utils';
import type { LiveEvent } from './types';
import type { PersistedLiveState } from './service';

export class LivePersistenceError extends Error {
  constructor(public code: string) { super(code); this.name = 'LivePersistenceError'; }
}
const invalid = (): never => { throw new LivePersistenceError('PERSISTENT_STATE_INVALID'); };
const cleanText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max && !/[<>\u0000-\u001f]/.test(value);
const uint = (value: unknown, max = 100_000_000): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
const nullableUsd = (value: unknown): value is number | null => value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0;
const date = (value: unknown): value is string => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value));
const quantity = (value: unknown): value is string => typeof value === 'string' && value.length <= 120 && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value));
function strings(value: unknown, max = 30): string[] {
  if (!Array.isArray(value) || value.length > max || !value.every(x => cleanText(x, 200))) return invalid();
  return [...value];
}

/** Reconstruct a complete row. A partial persisted object must never reach rendering or accounting. */
export function validateStoredEvent(raw: unknown, verification: 'verified' | 'rejected'): LiveEvent {
  const e = record(raw);
  if (e.chain !== 'ethereum' || e.verification !== verification || !cleanText(e.id, 512) || !isHash(e.txHash) || !isAddress(e.from) || !isAddress(e.to) && e.to !== null || !isAddress(e.wallet) && e.wallet !== null) return invalid();
  if (!cleanText(e.asset, 64) || !quantity(e.amount) || !(e.tokenAddress === null || isAddress(e.tokenAddress)) || !(e.decimals === null || uint(e.decimals, 36))) return invalid();
  if (!(e.blockNumber === null || uint(e.blockNumber)) || !(e.blockHash === null || isHash(e.blockHash)) || !(e.timestamp === null || date(e.timestamp)) || !(e.logIndex === null || uint(e.logIndex, 2_147_483_647))) return invalid();
  if (!(e.confirmations === null || uint(e.confirmations)) || !nullableUsd(e.usd) || !cleanText(e.source, 600) || !(e.sourceClassification === null || cleanText(e.sourceClassification, 120))) return invalid();
  if (!['transfer', 'swap', 'bridge', 'exchange-deposit', 'unknown'].includes(String(e.classification))) return invalid();
  if (e.rawAmount !== null && (typeof e.rawAmount !== 'string' || !/^\d{1,78}$/.test(e.rawAmount) || BigInt(e.rawAmount) >= (BigInt(1) << BigInt(256)))) return invalid();
  if (verification === 'verified' && (e.blockNumber === null || e.decimals === null || e.rawAmount === null || e.amount !== decimal(String(e.rawAmount), Number(e.decimals)) || e.to === null)) return invalid();
  let swap: LiveEvent['swap'];
  if (e.swap !== undefined) {
    const s = record(e.swap);
    if (!cleanText(s.inputAsset, 64) || !quantity(s.inputAmount) || !cleanText(s.outputAsset, 64) || !quantity(s.outputAmount) || !cleanText(s.venue, 80) || !cleanText(s.evidence, 200)) return invalid();
    if (s.inputUsd !== undefined && !nullableUsd(s.inputUsd) || s.priceOrigin !== undefined && s.priceOrigin !== null && !cleanText(s.priceOrigin, 600)) return invalid();
    swap = { inputAsset: s.inputAsset, inputAmount: s.inputAmount, outputAsset: s.outputAsset, outputAmount: s.outputAmount, venue: s.venue, evidence: s.evidence,
      ...(s.inputUsd !== undefined ? { inputUsd: s.inputUsd as number | null } : {}), ...(s.priceOrigin !== undefined ? { priceOrigin: s.priceOrigin as string | null } : {}) };
  }
  if (e.classification === 'swap' && !swap) return invalid();
  return { id: e.id, chain: 'ethereum', txHash: e.txHash.toLowerCase(), from: e.from.toLowerCase(), to: typeof e.to === 'string' ? e.to.toLowerCase() : null, wallet: typeof e.wallet === 'string' ? e.wallet.toLowerCase() : null,
    asset: e.asset, tokenAddress: typeof e.tokenAddress === 'string' ? e.tokenAddress.toLowerCase() : null, decimals: e.decimals as number | null, amount: e.amount,
    rawAmount: e.rawAmount as string | null, usd: e.usd as number | null, blockNumber: e.blockNumber as number | null, blockHash: typeof e.blockHash === 'string' ? e.blockHash.toLowerCase() : null,
    timestamp: e.timestamp as string | null, logIndex: e.logIndex as number | null, confirmations: e.confirmations as number | null,
    classification: e.classification as LiveEvent['classification'], sourceClassification: e.sourceClassification as string | null, verification,
    evidence: strings(e.evidence), warnings: strings(e.warnings), source: e.source, explorerUrl: `https://etherscan.io/tx/${e.txHash.toLowerCase()}`, ...(swap ? { swap } : {}) };
}

export function retainNewestEvents(events: LiveEvent[], limit: number): LiveEvent[] {
  const byId = new Map(events.map(event => [event.id, event]));
  return [...byId.values()].sort((a, b) => (a.blockNumber ?? -1) - (b.blockNumber ?? -1)
    || (Date.parse(a.timestamp || '') || 0) - (Date.parse(b.timestamp || '') || 0)
    || (a.logIndex ?? -1) - (b.logIndex ?? -1) || a.id.localeCompare(b.id)).slice(-limit);
}
export function validatePersistentState(raw: unknown): PersistedLiveState {
  const state = record(raw);
  if (state.version !== 1 || !date(state.updatedAt) || !(state.checkpoint === null || uint(state.checkpoint))) return invalid();
  if (!Array.isArray(state.events) || state.events.length > 5000 || !Array.isArray(state.rejectedEvents) || state.rejectedEvents.length > 1000 || !Array.isArray(state.trackedWallets) || state.trackedWallets.length > 1000 || !state.trackedWallets.every(isAddress)) return invalid();
  return { version: 1, updatedAt: new Date(Date.parse(state.updatedAt)).toISOString(), checkpoint: state.checkpoint as number | null,
    events: retainNewestEvents(state.events.map(e => validateStoredEvent(e, 'verified')), 1000),
    rejectedEvents: retainNewestEvents(state.rejectedEvents.map(e => validateStoredEvent(e, 'rejected')), 100),
    trackedWallets: [...new Set(state.trackedWallets.map(a => a.toLowerCase()))].slice(0, 100) };
}
