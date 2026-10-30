import { isAddress, isHash } from '../chain/codec';
import { isBtcAddress, isBtcHash, record } from './utils';
import type { LiveEvent, LiveSnapshot, TransactionSnapshot, WalletSnapshot } from './types';

const invalid = (): never => { throw new Error('OBSERVATION_SCHEMA_INVALID'); };
const array = (value: unknown, max: number) => { if (!Array.isArray(value) || value.length > max) return invalid(); return value; };
const date = (value: unknown) => value === null || typeof value === 'string' && Number.isFinite(Date.parse(value));
const num = (value: unknown) => value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0;
const quantity = (value: unknown) => typeof value === 'string' && /^\d+(\.\d+)?(e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value));
const verification = (value: unknown) => ['verified', 'source-reported', 'unverified', 'rejected'].includes(String(value));
const string = (value: unknown, max = 600) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f<>]/.test(value);
const strings = (value: unknown, max = 100) => array(value, max).every(v => string(v));
const chain = (value: unknown) => ['ethereum', 'bitcoin', 'tron', 'solana', 'xrp', 'hyperliquid'].includes(String(value));
function holding(value: unknown) { const h = record(value); if (!string(h.asset, 64) || !quantity(h.amount) || !num(h.usd) || !num(h.priceUsd) || !num(h.decimals) || !date(h.observedAt) || !verification(h.verification) || !(h.rawAmount === null || typeof h.rawAmount === 'string' && /^\d{1,100}$/.test(h.rawAmount)) || !(h.tokenAddress === null || string(h.tokenAddress, 100))) invalid(); return value; }
function wallet(value: unknown) { const w = record(value); if (!chain(w.chain) || !string(w.address, 100) || !string(w.label, 100) || !num(w.totalUsd) || !date(w.observedAt) || !verification(w.verification)) invalid(); array(w.holdings, 150).forEach(holding); return value; }
function event(value: unknown) { const e = record(value); if (!string(e.id, 600) || !chain(e.chain) || !string(e.txHash, 140) || !string(e.asset, 64) || !quantity(e.amount) || !num(e.usd) || !num(e.blockNumber) || !date(e.timestamp) || !verification(e.verification) || !strings(e.evidence) || !strings(e.warnings)) invalid(); if (e.chain === 'ethereum' && (!isHash(e.txHash) || !(e.from === null || isAddress(e.from)) || !(e.to === null || isAddress(e.to)) || !(e.tokenAddress === null || isAddress(e.tokenAddress)))) invalid(); if (e.chain === 'bitcoin' && !isBtcHash(e.txHash)) invalid(); return value as LiveEvent; }
function providers(value: unknown) { for (const provider of array(value, 100)) { const p = record(provider); if (!string(p.id, 100) || !['ok', 'partial', 'unavailable', 'cached'].includes(String(p.state)) || !date(p.checkedAt) || !strings(p.covers)) invalid(); } }
function base(raw: unknown) { const value = record(raw); if (!['live', 'degraded', 'snapshot'].includes(String(value.mode)) || !date(value.fetchedAt) || value.fetchedAt === null || !date(value.observedAt) || !strings(value.warnings, 150)) invalid(); providers(value.providers); return value; }
export function validateLiveSnapshot(raw: unknown): LiveSnapshot {
  const value = base(raw); if (value.version !== 1 || !string(value.id, 160) || !num(value.refreshMs)) invalid();
  array(value.wallets, 200).forEach(wallet); array(value.events, 5000).forEach(event); array(value.rejectedEvents, 500).forEach(event);
  for (const rawToken of array(value.tokens, 200)) { const t = record(rawToken); if (!string(t.asset, 64) || !quantity(t.heldAmount) || !num(t.heldUsd) || !num(t.priceUsd) || !verification(t.verification)) invalid(); }
  const stats = record(value.stats), cursor = record(value.cursor), secondary = record(value.secondary);
  if (!num(stats.trackedWallets) || !num(stats.trackedTokens) || !num(stats.verifiedEvents) || typeof cursor.complete !== 'boolean' || !Array.isArray(value.activity) || !('bitcoin' in secondary) || !('hyperliquid' in secondary)) invalid();
  return structuredClone(value) as unknown as LiveSnapshot;
}
export function validateWalletSnapshot(raw: unknown): WalletSnapshot { const value = base(raw); if (!chain(value.chain) || !string(value.address, 100) || value.chain === 'ethereum' && !isAddress(value.address) || value.chain === 'bitcoin' && !isBtcAddress(value.address)) invalid(); wallet(value.wallet); array(value.events, 2000).forEach(event); array(value.frontier, 500); if (typeof record(value.cursor).complete !== 'boolean') invalid(); return structuredClone(value) as unknown as WalletSnapshot; }
export function validateTransactionSnapshot(raw: unknown): TransactionSnapshot { const value = base(raw); if (!chain(value.chain) || !string(value.txHash, 140) || !verification(value.verification)) invalid(); array(value.events, 1000).forEach(event); array(value.rejectedEvents, 1000).forEach(event); return structuredClone(value) as unknown as TransactionSnapshot; }
