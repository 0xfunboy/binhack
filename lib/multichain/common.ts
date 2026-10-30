import type { LiveEvent, LiveHolding, LiveWallet, ProviderStatus, WalletSnapshot } from '../live/types';
import type { AdditionalChain } from './types';

export class MonitorError extends Error {
  constructor(public code: string, public status = 503, public retryAfterMs: number | null = null) { super(code); }
}
export const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
export const array = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
export const integer = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
export function rawInteger(v: unknown): string | null {
  if (typeof v === 'number') return integer(v) === null ? null : String(v);
  return typeof v === 'string' && /^\d{1,78}$/.test(v) ? BigInt(v).toString() : null;
}
export function units(raw: string, decimals: number): string {
  const value = BigInt(raw).toString().padStart(decimals + 1, '0');
  return decimals ? `${value.slice(0, -decimals)}.${value.slice(-decimals)}`.replace(/0+$/, '').replace(/\.$/, '') : value;
}
export function timestamp(value: unknown, multiplier = 1000): string | null {
  const n = integer(value); if (n === null || n * multiplier > Date.now() + 600_000) return null;
  try { return new Date(n * multiplier).toISOString(); } catch { return null; }
}
export function explorer(chain: AdditionalChain, address: string, transaction = false): string {
  if (chain === 'tron') return `https://tronscan.org/#/${transaction ? 'transaction' : 'address'}/${address}`;
  if (chain === 'solana') return `https://solscan.io/${transaction ? 'tx' : 'account'}/${address}`;
  return `https://livenet.xrpl.org/${transaction ? 'transactions' : 'accounts'}/${address}`;
}
export function holding(asset: string, raw: string, decimals: number, at: string, tokenAddress: string | null = null): LiveHolding {
  return { asset, tokenAddress, rawAmount: raw, amount: units(raw, decimals), decimals, usd: null, priceUsd: null,
    verification: 'verified', priceOrigin: null, observedAt: at };
}
export function walletBase(chain: AdditionalChain, address: string, label?: string): LiveWallet {
  return { address, chain, label: label || `${chain.toUpperCase()} ${address.slice(0, 10)}`, attribution: label ? 'source-reported' : 'user-requested',
    holdings: [], totalUsd: null, verification: 'unverified', observedAt: null, explorerUrl: explorer(chain, address) };
}
export function eventBase(chain: AdditionalChain, hash: string, wallet: string, source: string): LiveEvent {
  return { id: `${chain}:${hash}`, chain, txHash: hash, blockNumber: null, blockHash: null, timestamp: null, logIndex: null,
    from: null, to: null, wallet, asset: '', tokenAddress: null, decimals: null, amount: '0', rawAmount: null, usd: null,
    classification: 'transfer', sourceClassification: null, verification: 'verified', evidence: [], source,
    explorerUrl: explorer(chain, hash, true), confirmations: null, warnings: ['ADDRESS_CONTROL_NOT_INFERRED', 'TRANSFER_IS_NOT_A_SALE'] };
}

// All URLs come from fixed chain adapters. User input is never a fetch destination.
export async function fetchJson(url: string, body?: unknown, deadline = Date.now() + 7_000, providerHeaders: Record<string, string> = {}): Promise<unknown> {
  const remaining = Math.min(7_000, deadline - Date.now()); if (remaining <= 0) throw new MonitorError('PROVIDER_TIME_BUDGET_EXCEEDED');
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), remaining);
  try {
    // Workers does not implement redirect: 'error'. Manual mode plus an explicit
    // 3xx rejection keeps the fixed-provider boundary without a synchronous TypeError.
    const response = await fetch(url, { method: body ? 'POST' : 'GET', redirect: 'manual', signal: controller.signal,
      headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'funboy-onchain-analysis/2.0', ...providerHeaders },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new MonitorError('PROVIDER_REDIRECT_BLOCKED'); }
    if (!response.ok) {
      const retryAfter = response.headers.get('retry-after');
      const retryMs = retryAfter === null ? null : /^\d{1,7}$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
      await response.body?.cancel();
      throw new MonitorError(response.status === 429 ? 'PROVIDER_RATE_LIMITED' : `PROVIDER_HTTP_${response.status}`, 503,
        retryMs !== null && Number.isFinite(retryMs) && retryMs > 0 ? retryMs : null);
    }
    if (!response.body || Number(response.headers.get('content-length') || 0) > 2_000_000) throw new MonitorError('PROVIDER_RESPONSE_TOO_LARGE');
    const reader = response.body.getReader(), decoder = new TextDecoder(); let bytes = 0, text = '';
    try {
      for (;;) { const item = await reader.read(); if (item.done) break; bytes += item.value.byteLength;
        if (bytes > 2_000_000) throw new MonitorError('PROVIDER_RESPONSE_TOO_LARGE'); text += decoder.decode(item.value, { stream: true }); }
      return JSON.parse(text + decoder.decode());
    } finally { await reader.cancel().catch(() => undefined); }
  } catch (e) { throw e instanceof MonitorError ? e : new MonitorError(controller.signal.aborted ? 'PROVIDER_TIMEOUT' : e instanceof SyntaxError ? 'PROVIDER_JSON_INVALID' : 'PROVIDER_UNAVAILABLE'); }
  finally { clearTimeout(timeout); }
}
export async function measured<T>(id: string, covers: string[], read: () => Promise<T>): Promise<{ value: T | null; provider: ProviderStatus }> {
  const start = Date.now();
  try { return { value: await read(), provider: { id, state: 'ok', checkedAt: new Date().toISOString(), latencyMs: Date.now() - start, error: null, covers } }; }
  catch (e) { return { value: null, provider: { id, state: 'unavailable', checkedAt: new Date().toISOString(), latencyMs: Date.now() - start, error: e instanceof MonitorError ? e.code : 'PROVIDER_RESPONSE_INVALID', covers } }; }
}
export function cursorEncode(chain: AdditionalChain, address: string, data: unknown): string { return btoa(JSON.stringify({ v: 1, chain, address, data })); }
export function cursorDecode(raw: string | null, chain: AdditionalChain, address: string): unknown {
  if (!raw) return null;
  try { if (raw.length > 1800) throw new Error(); const value = record(JSON.parse(atob(raw)));
    if (value.v !== 1 || value.chain !== chain || value.address !== address) throw new Error(); return value.data;
  } catch { throw new MonitorError('INVALID_MULTICHAIN_CURSOR', 400); }
}
export function snapshot(wallet: LiveWallet, events: LiveEvent[], providers: ProviderStatus[], warnings: string[], cursor: WalletSnapshot['cursor'], at: string): WalletSnapshot {
  const unique = [...new Map(events.map(event => [event.id, event])).values()].sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  wallet.verification = wallet.holdings.length ? 'verified' : 'unverified';
  wallet.observedAt = wallet.holdings.length ? at : null;
  return { mode: providers.every(p => p.state === 'ok') ? 'live' : 'degraded', chain: wallet.chain, address: wallet.address, fetchedAt: at,
    observedAt: wallet.observedAt, block: null, wallet, events: unique, providers, warnings: [...new Set(warnings)], cursor,
    frontier: unique.filter(e => e.from === wallet.address && e.to && e.to !== wallet.address && e.verification === 'verified')
      .map(e => ({ address: e.to!, chain: e.chain, txHash: e.txHash, asset: e.asset, amount: e.amount, verification: e.verification })) };
}

const BITCOIN_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58Decode(value: string): Uint8Array {
  if (!value || value.length > 90) throw new MonitorError('INVALID_ADDRESS', 400);
  let n = BigInt(0);
  for (const char of value) { const digit = BITCOIN_ALPHABET.indexOf(char); if (digit < 0) throw new MonitorError('INVALID_ADDRESS', 400); n = n * BigInt(58) + BigInt(digit); }
  const bytes: number[] = []; while (n > BigInt(0)) { bytes.unshift(Number(n % BigInt(256))); n /= BigInt(256); }
  for (const char of value) { if (char !== '1') break; bytes.unshift(0); }
  return Uint8Array.from(bytes);
}
export function base58Encode(bytes: Uint8Array): string {
  let n = BigInt(0); for (const byte of bytes) n = n * BigInt(256) + BigInt(byte);
  let result = ''; while (n > BigInt(0)) { result = BITCOIN_ALPHABET[Number(n % BigInt(58))] + result; n /= BigInt(58); }
  for (const byte of bytes) { if (byte) break; result = '1' + result; }
  return result;
}
async function checksum(bytes: Uint8Array): Promise<Uint8Array> {
  const one = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', one)).slice(0, 4);
}
export async function tronHex(address: string): Promise<string> {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) throw new MonitorError('INVALID_TRON_ADDRESS', 400);
  const bytes = base58Decode(address); if (bytes.length !== 25 || bytes[0] !== 0x41) throw new MonitorError('INVALID_TRON_ADDRESS', 400);
  const check = await checksum(bytes.slice(0, 21)); if (!check.every((v, i) => v === bytes[i + 21])) throw new MonitorError('INVALID_TRON_CHECKSUM', 400);
  return [...bytes.slice(0, 21)].map(n => n.toString(16).padStart(2, '0')).join('');
}
const tronAddressCache = new Map<string, string>();
export async function tronBase58(value: unknown): Promise<string | null> {
  if (typeof value !== 'string') return null;
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value)) { try { await tronHex(value); return value; } catch { return null; } }
  const raw = value.replace(/^0x/, '').toLowerCase(); if (!/^41[\da-f]{40}$/.test(raw)) return null;
  if (tronAddressCache.has(raw)) return tronAddressCache.get(raw)!;
  const bytes = Uint8Array.from(raw.match(/../g)!.map(n => parseInt(n, 16))), combined = new Uint8Array(25);
  combined.set(bytes); combined.set(await checksum(bytes), 21); const result = base58Encode(combined);
  tronAddressCache.set(raw, result); if (tronAddressCache.size > 500) tronAddressCache.delete(tronAddressCache.keys().next().value!);
  return result;
}
export function isSolanaAddress(value: unknown): value is string { try { return typeof value === 'string' && base58Decode(value).length === 32; } catch { return false; } }
export function isSignature(value: unknown): value is string { try { return typeof value === 'string' && base58Decode(value).length === 64; } catch { return false; } }
export const isXrpAddress = (v: unknown): v is string => typeof v === 'string' && /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(v);
