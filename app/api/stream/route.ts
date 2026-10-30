import { peekPersistedLiveSnapshot, requestLiveRefresh } from '@/lib/live/persisted';
export const dynamic = 'force-dynamic';
const connections = new Map<string, Map<number, number>>();
let sequence = 0;
/** The initial frame is synchronous known data. No stream ever awaits a different request's I/O. */
export function GET(request: Request) {
  const now = Date.now(), client = request.headers.get('cf-connecting-ip') || 'local';
  for (const [key, values] of connections) { for (const [id, expiry] of values) if (expiry < now) values.delete(id); if (!values.size) connections.delete(key); }
  const total = [...connections.values()].reduce((n, values) => n + values.size, 0);
  if (total >= 24 || (connections.get(client)?.size || 0) >= 3) return Response.json({ error: 'STREAM_CONNECTION_LIMIT', retryable: true }, { status: 429, headers: { 'retry-after': '10', 'cache-control': 'no-store' } });
  const id = ++sequence, leases = connections.get(client) || new Map<number, number>(); leases.set(id, now + 115_000); connections.set(client, leases);
  let close = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder(); let stopped = false, lastId = '';
      const send = (event: string, value: unknown, eventId?: string) => { if (!stopped) try { controller.enqueue(encoder.encode(`${eventId ? `id: ${eventId}\n` : ''}event: ${event}\ndata: ${JSON.stringify(value)}\n\n`)); } catch { close(); } };
      const snapshot = () => { const value = peekPersistedLiveSnapshot(); const failure = value.providers.find(p => p.id === 'live-refresh' && p.state === 'unavailable'); const key = `${value.id}:${failure?.checkedAt || ''}:${value.freshness?.reason || ''}`; if (key !== lastId) { send('snapshot', value, value.id); if (failure) send('status', { mode: value.mode, error: failure.error, at: failure.checkedAt }); lastId = key; } requestLiveRefresh(); };
      const heartbeat = setInterval(() => send('heartbeat', { at: new Date().toISOString() }), 10_000);
      const refresh = setInterval(snapshot, 1000);
      const lifetime = setTimeout(() => { send('reconnect', { afterMs: 5000 }); close(); }, 110_000);
      close = () => { if (stopped) return; stopped = true; clearInterval(heartbeat); clearInterval(refresh); clearTimeout(lifetime);
        request.signal.removeEventListener('abort', close); connections.get(client)?.delete(id); if (!connections.get(client)?.size) connections.delete(client);
        try { controller.close(); } catch { /* Reader already closed. */ } };
      request.signal.addEventListener('abort', close, { once: true });
      controller.enqueue(encoder.encode('retry: 5000\n: funboy known data, independently refreshed observations\n\n'));
      snapshot(); if (request.signal.aborted) close();
    }, cancel() { close(); },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff' } });
}
