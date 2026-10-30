import { MonitorError } from '@/lib/multichain/common';
import { parseMultichainQuery } from '@/lib/multichain/service';
import { getRetainedMultichainOverview, getRetainedMultichainWallet } from '@/lib/multichain/runtime';

export const dynamic = 'force-dynamic';
const clients = new Map<string, { at: number; count: number }>();

export async function GET(request: Request) {
  try {
    const query = parseMultichainQuery(request.url), now = Date.now();
    const client = request.headers.get('cf-connecting-ip') || 'local', bucket = clients.get(client);
    if (bucket && now - bucket.at < 60_000 && bucket.count >= 18) throw new MonitorError('MULTICHAIN_RATE_LIMITED', 429);
    clients.set(client, bucket && now - bucket.at < 60_000 ? { ...bucket, count: bucket.count + 1 } : { at: now, count: 1 });
    if (clients.size > 500) clients.delete(clients.keys().next().value!);
    const result = query ? await getRetainedMultichainWallet(query.chain, query.address, query.cursor) : await getRetainedMultichainOverview();
    return Response.json(result, { headers: { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
  } catch (error) {
    const known = error instanceof MonitorError;
    return Response.json({ mode: 'degraded', error: known ? error.code : 'MULTICHAIN_UNAVAILABLE', fetchedAt: new Date().toISOString(), retryable: !known || error.status !== 400 },
      { status: known ? error.status : 503, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }
}
