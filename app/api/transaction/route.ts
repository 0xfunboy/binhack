import { api } from '@/lib/chain/http';
import { getRetainedTransactionSnapshot } from '@/lib/live/retained-inspectors';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, () => getRetainedTransactionSnapshot(new URL(request.url).searchParams), 0); }
