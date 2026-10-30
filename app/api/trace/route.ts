import { traceAddress } from '@/lib/chain/trace';
import { api } from '@/lib/chain/http';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, () => traceAddress(new URL(request.url).searchParams)); }
