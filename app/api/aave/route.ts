import { readAave } from '@/lib/chain/aave';
import { api } from '@/lib/chain/http';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, () => readAave(new URL(request.url).searchParams)); }
