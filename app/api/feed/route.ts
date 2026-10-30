import { referenceFeed } from '@/lib/chain/feed';
import { api } from '@/lib/chain/http';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, referenceFeed); }
