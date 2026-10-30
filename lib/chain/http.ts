import { ChainError } from './rpc';

const cache = new Map<string, { until: number; value: unknown }>();
const activeLeases = new Map<number, number>();
let sequence = 0;
const clients = new Map<string, { since: number; count: number }>();


export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } });
}
export async function api(request: Request, task: () => Promise<unknown>, cacheMilliseconds = 20_000) {
  try {
    const url = new URL(request.url);
    if (url.search.length > 1200) throw new ChainError('QUERY_TOO_LONG', 400);
    const keys = [...url.searchParams.keys()];
    if (new Set(keys).size !== keys.length) throw new ChainError('DUPLICATE_QUERY_PARAMETER', 400);
    url.searchParams.sort();
    const key = url.pathname + '?' + url.searchParams.toString();
    const current = cache.get(key);
    if (current && current.until > Date.now()) return json(current.value);
    const client = request.headers.get('cf-connecting-ip') || 'local';
    const now = Date.now();
    const bucket = clients.get(client);
    if (bucket && now - bucket.since < 60_000 && bucket.count >= 18) throw new ChainError('REQUEST_RATE_LIMITED', 429);
    clients.set(client, bucket && now - bucket.since < 60_000 ? { ...bucket, count: bucket.count + 1 } : { since: now, count: 1 });
    if (clients.size > 512) clients.delete(clients.keys().next().value!);
    for (const [id, expiry] of activeLeases) if (expiry <= now) activeLeases.delete(id);
    if (activeLeases.size >= 4) throw new ChainError('SERVER_BUSY', 429);
    const lease = ++sequence; activeLeases.set(lease, now + 28_000);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const value = await Promise.race([Promise.resolve().then(task), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ChainError('REQUEST_TIME_BUDGET_EXCEEDED')), 27_000); })]);
      cache.set(key, { value, until: now + cacheMilliseconds });
      if (cache.size > 128) cache.delete(cache.keys().next().value!);
      return json(value);
    } finally { if (timer) clearTimeout(timer); activeLeases.delete(lease); }
  } catch (error) {
    const code = error instanceof ChainError ? error.code : 'UPSTREAM_RESPONSE_INVALID';
    const status = error instanceof ChainError ? error.status : 503;
    return json({ mode: 'unavailable', error: code, asOf: new Date().toISOString(), retryable: status >= 429,
      message: status === 400 ? 'Check the address and block range.' : 'The upstream data source did not provide a usable response. No live values have been inferred.' }, status);
  }
}
