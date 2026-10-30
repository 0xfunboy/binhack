import { api } from '@/lib/chain/http';
import { getPersistedLiveSnapshot } from '@/lib/live/persisted';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, getPersistedLiveSnapshot, 0); }
