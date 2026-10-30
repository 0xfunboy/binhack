import { ChainError, errorCode } from '../chain/rpc';
import type { ProviderStatus } from './types';

export const REFRESH_MS = 15_000;
export const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
export const text = (value: unknown, max = 100) => typeof value === 'string' ? value.replace(/[<>\u0000-\u001f]/g, '').slice(0, max) : '';
export const finite = (value: unknown): number | null => (typeof value === 'number' || typeof value === 'string') && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
export const nonnegative = (value: unknown): number | null => { const n = finite(value); return n !== null && n >= 0 ? n : null; };
export function iso(value: unknown) { const n = Date.parse(String(value)); return Number.isFinite(n) ? new Date(n).toISOString() : null; }
export function integer(value: unknown): number | null { const n = finite(value); return n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null; }
export function amount(value: unknown): string | null { const n = nonnegative(value); return n !== null ? String(n) : null; }
export function isBtcAddress(value: unknown): value is string { return typeof value === 'string' && /^(bc1[ac-hj-np-z02-9]{11,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(value); }
export function isBtcHash(value: unknown): value is string { return typeof value === 'string' && /^[a-fA-F0-9]{64}$/.test(value); }
export const unique = <T>(items: T[]) => [...new Set(items)];
export function usd(value: string, price: number | null) { const n = Number(value); return price !== null && Number.isFinite(n) && Number.isFinite(n * price) ? n * price : null; }

/** Fixed provider URLs are assembled by callers. Never accept an arbitrary URL from a request. */
export async function fetchJson(url: string, options: RequestInit = {}, deadline = Date.now() + 6500): Promise<unknown> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new ChainError('LIVE_TIME_BUDGET_EXCEEDED');
  try {
    const response = await fetch(url, { ...options, headers: { accept: 'application/json', 'user-agent': 'funboy-onchain-analysis/2.0', ...options.headers }, signal: AbortSignal.timeout(Math.min(6500, remaining)) });
    if (!response.ok) { await response.body?.cancel(); throw new ChainError(response.status === 429 ? 'LIVE_PROVIDER_RATE_LIMITED' : `LIVE_PROVIDER_HTTP_${response.status}`); }
    if (Number(response.headers.get('content-length') || 0) > 4_000_000) throw new ChainError('LIVE_RESPONSE_TOO_LARGE');
    const body = await response.text();
    if (body.length > 4_000_000) throw new ChainError('LIVE_RESPONSE_TOO_LARGE');
    return JSON.parse(body);
  } catch (error) { if (error instanceof ChainError) throw error; throw new ChainError('LIVE_PROVIDER_UNREACHABLE'); }
}
export async function measured<T>(id: string, covers: string[], task: () => Promise<T>): Promise<{ value: T | null; provider: ProviderStatus }> {
  const start = Date.now();
  try { return { value: await task(), provider: { id, state: 'ok', checkedAt: new Date().toISOString(), latencyMs: Date.now() - start, error: null, covers } }; }
  catch (error) { return { value: null, provider: { id, state: 'unavailable', checkedAt: new Date().toISOString(), latencyMs: Date.now() - start, error: errorCode(error), covers } }; }
}
export async function mapLimit<T, U>(items: T[], limit: number, task: (item: T, index: number) => Promise<U>): Promise<PromiseSettledResult<U>[]> {
  const results: PromiseSettledResult<U>[] = new Array(items.length);
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) { const n = index++; try { results[n] = { status: 'fulfilled', value: await task(items[n], n) }; } catch (reason) { results[n] = { status: 'rejected', reason }; } }
  }));
  return results;
}
export function boundedMapSet<K, V>(map: Map<K, V>, key: K, value: V, max: number) { map.set(key, value); while (map.size > max) map.delete(map.keys().next().value!); }
