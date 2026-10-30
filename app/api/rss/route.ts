import { newsScope, toRss } from '@/lib/news/service';
import { getRetainedNews } from '@/lib/news/runtime';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const scope = newsScope(request);
  if (!scope) return new Response('Use scope=incident or scope=all.', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const result = await getRetainedNews(scope);
  return new Response(toRss(result, request.url), { headers: {
    'content-type': 'application/rss+xml; charset=utf-8',
    'cache-control': 'public, max-age=30, s-maxage=60',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    'x-feed-status': result.mode,
  } });
}
