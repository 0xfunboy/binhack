import { api } from '@/lib/chain/http';
import { getRetainedWalletSnapshot } from '@/lib/live/retained-inspectors';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, () => getRetainedWalletSnapshot(new URL(request.url).searchParams), 0); }
