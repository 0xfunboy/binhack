import { newsScope } from '@/lib/news/service';
import { getRetainedNews } from '@/lib/news/runtime';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const scope = newsScope(request);
  if (!scope) return Response.json({ error: 'INVALID_SCOPE', message: 'Use scope=incident or scope=all.' }, { status: 400 });
  const result = await getRetainedNews(scope);
  return Response.json(result, { headers: { 'cache-control': 'public, max-age=30, s-maxage=60', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } });
}
