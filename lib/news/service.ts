import { MAX_FEED_BYTES, parseFeed, plainText, sourceUrl, type ParsedNews, xmlEscape } from './parser';
import { NEWS_SOURCES } from './sources';
import type { FeedDefinition, NewsItem, NewsResult, NewsScope, NewsSourceStatus } from './types';

const CACHE_TTL = 90_000;
const TIMEOUT = 8_000;
const MAX_ITEMS = 30;
export type StoredFeed = { version: 1; sourceId: string; items: ParsedNews[]; observedAt: string; timestamp: number; origin?: 'baseline' | 'retained' };
type FeedResult = StoredFeed & { source: FeedDefinition; status: NewsSourceStatus['status']; error: string | null };
const previous = new Map<string, StoredFeed>();
let cached: { until: number; feeds: FeedResult[]; fetchedAt: string } | undefined;

export function validateStoredFeed(raw: unknown, sourceId: string): StoredFeed {
  const source = NEWS_SOURCES.find(value => value.id === sourceId);
  const value = raw as Partial<StoredFeed> | null;
  if (!source || !value || value.version !== 1 || value.sourceId !== sourceId || !Array.isArray(value.items) || value.items.length > 120 || typeof value.observedAt !== 'string'
    || !Number.isFinite(Date.parse(value.observedAt)) || Date.parse(value.observedAt) > Date.now() + 60_000) throw new Error('STORED_FEED_INVALID');
  const items = value.items.map(item => {
    if (!item || typeof item.id !== 'string' || item.id.length > 300 || typeof item.title !== 'string' || typeof item.url !== 'string' || item.sourceId !== sourceId
      || sourceUrl(item.url, source) !== item.url || typeof item.incident !== 'boolean'
      || item.publishedAt !== null && (typeof item.publishedAt !== 'string' || !Number.isFinite(Date.parse(item.publishedAt)) || Date.parse(item.publishedAt) > Date.now() + 300_000)) throw new Error('STORED_HEADLINE_INVALID');
    return { id: item.id, url: item.url, sourceId, publishedAt: item.publishedAt, incident: item.incident, title: plainText(item.title, 600), publisher: source.label, category: source.category, language: 'en' as const,
      freshness: { state: 'retained' as const, checkedAt: value.observedAt!, observedAt: value.observedAt!, reason: 'LAST_KNOWN_PUBLISHER_OBSERVATION' } };
  });
  return { version: 1, sourceId, items, observedAt: value.observedAt, timestamp: Date.parse(value.observedAt), origin: 'retained' };
}

export function restoreStoredFeed(raw: unknown, sourceId: string, origin: 'baseline' | 'retained' = 'retained') {
  const value = { ...validateStoredFeed(raw, sourceId), origin }, old = previous.get(sourceId);
  if (!old || value.timestamp > old.timestamp) { previous.set(sourceId, value); cached = undefined; }
}
export function getStoredFeed(sourceId: string): StoredFeed | null { const value = previous.get(sourceId); return value ? structuredClone(value) : null; }
export function seedNewsResult(result: NewsResult) {
  for (const source of result.sources) {
    if (!source.observedAt) continue;
    restoreStoredFeed({ version: 1, sourceId: source.id, observedAt: source.observedAt,
      items: result.items.filter(item => item.sourceId === source.id).map(item => ({ ...item, incident: result.scope === 'incident' })) }, source.id, 'baseline');
  }
}

async function boundedBody(response: Response): Promise<string> {
  const length = response.headers.get('content-length');
  if (length && Number(length) > MAX_FEED_BYTES) throw new Error('FEED_TOO_LARGE');
  if (!response.body) throw new Error('EMPTY_FEED');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let result = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FEED_BYTES) throw new Error('FEED_TOO_LARGE');
      result += decoder.decode(value, { stream: true });
    }
    return result + decoder.decode();
  } finally { await reader.cancel().catch(() => undefined); }
}

async function readFeed(source: FeedDefinition): Promise<FeedResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    const response = await fetch(source.url, {
      signal: controller.signal,
      // Cloudflare Workers supports manual redirects, but throws for 'error'.
      redirect: 'manual',
      headers: { accept: 'application/rss+xml, application/xml, text/xml;q=0.9', 'user-agent': 'FunboyOnchainAnalysis/1.0 (public RSS reader)' },
    });
    if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new Error('FEED_REDIRECT_BLOCKED'); }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`FEED_HTTP_${response.status}`); }
    const xml = await boundedBody(response);
    const now = Date.now();
    const observedAt = new Date(now).toISOString();
    const value: StoredFeed = { version: 1, sourceId: source.id,
      items: parseFeed(xml, source, now).map(item => ({ ...item, freshness: { state: 'fresh', checkedAt: observedAt, observedAt, reason: null } })), observedAt, timestamp: now };
    previous.set(source.id, value);
    return { ...value, source, status: 'ok', error: null };
  } catch (cause) {
    const error = cause instanceof Error && /^(?:FEED_[A-Z_0-9]+|INVALID_FEED|EMPTY_FEED)$/.test(cause.message) ? cause.message
      : controller.signal.aborted ? 'FEED_TIMEOUT' : 'FEED_UNAVAILABLE';
    const last = previous.get(source.id);
    if (last) return { ...last, source, status: 'cached', error };
    return { version: 1, sourceId: source.id, source, status: 'unavailable', items: [], observedAt: '', timestamp: 0, error };
  } finally { clearTimeout(timer); }
}

async function readFeeds(force = false): Promise<{ feeds: FeedResult[]; fetchedAt: string }> {
  if (!force && cached && cached.until > Date.now()) return cached;
  const feeds = await Promise.all(NEWS_SOURCES.map(readFeed));
  const fetchedAt = new Date().toISOString();
  const value = { feeds, fetchedAt, until: Date.now() + CACHE_TTL };
  cached = value;
  return value;
}
export function newsNeedsRefresh() { return !cached || cached.until <= Date.now(); }

export function getStoredNews(scope: NewsScope): NewsResult {
  if (cached && cached.until > Date.now()) return resultFromFeeds(scope, cached);
  const fetchedAt = cached?.fetchedAt || [...previous.values()].map(value => value.observedAt).sort().at(-1) || new Date().toISOString();
  const feeds: FeedResult[] = NEWS_SOURCES.map(source => {
    const value = previous.get(source.id);
    return value ? { ...value, source, status: 'cached', error: 'REFRESH_PENDING' }
      : { version: 1, sourceId: source.id, source, status: 'unavailable', items: [], observedAt: '', timestamp: 0, error: 'NO_KNOWN_FEED' };
  });
  return resultFromFeeds(scope, { feeds, fetchedAt });
}

export function newsScope(request: Request): NewsScope | null {
  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some((key) => key !== 'scope') || params.getAll('scope').length > 1) return null;
  const scope = params.get('scope') ?? 'incident';
  return scope === 'incident' || scope === 'all' ? scope : null;
}

export async function getNews(scope: NewsScope, force = false): Promise<NewsResult> {
  return resultFromFeeds(scope, await readFeeds(force));
}

function resultFromFeeds(scope: NewsScope, { feeds, fetchedAt }: { feeds: FeedResult[]; fetchedAt: string }): NewsResult {
  const seen = new Set<string>();
  const items: NewsItem[] = feeds.flatMap((feed) => feed.items)
    .filter((item) => scope === 'all' || item.incident)
    .sort((a, b) => (b.publishedAt ? Date.parse(b.publishedAt) : 0) - (a.publishedAt ? Date.parse(a.publishedAt) : 0))
    .filter((item) => { if (seen.has(item.url)) return false; seen.add(item.url); return true; })
    .slice(0, MAX_ITEMS)
    .map((item) => {
      const feed = feeds.find(value => value.source.id === item.sourceId)!;
      return { id: item.id, title: item.title, url: item.url, publisher: item.publisher,
        publishedAt: item.publishedAt, category: item.category, language: item.language, sourceId: item.sourceId,
        freshness: { state: feed.status === 'ok' ? 'fresh' : feed.origin === 'baseline' ? 'baseline' : 'retained', checkedAt: fetchedAt, observedAt: feed.observedAt || null,
          reason: feed.status === 'ok' ? null : feed.error || 'LAST_KNOWN_PUBLISHER_OBSERVATION' } };
    });
  const sources: NewsSourceStatus[] = feeds.map((feed) => ({
    id: feed.source.id, label: feed.source.label, url: feed.source.url, status: feed.status,
    itemCount: feed.items.filter((item) => scope === 'all' || item.incident).length,
    lastPublishedAt: feed.items.map((item) => item.publishedAt).filter((value): value is string => !!value).sort().at(-1) ?? null,
    observedAt: feed.observedAt || null, error: feed.error,
    freshness: { state: feed.status === 'ok' ? 'fresh' : feed.origin === 'baseline' ? 'baseline' : 'retained', checkedAt: fetchedAt, observedAt: feed.observedAt || null, reason: feed.error },
  }));
  const mode = sources.every((source) => source.status === 'ok') ? 'live'
    : sources.every((source) => source.status === 'unavailable') ? 'unavailable' : 'degraded';
  const warnings = [
    'Publisher headlines are external reporting, not independently verified blockchain evidence.',
    'Headlines remain in their source language. Aave governance includes community posts, not only official statements.',
    'A successful refresh means the feeds were retrieved; an older publication time is not a new incident event.',
  ];
  if (sources.some((source) => source.status === 'cached')) warnings.push('One or more publishers are unavailable or refreshing. Their last known feed is retained with its original observation and publication dates.');
  if (sources.some((source) => source.status === 'unavailable')) warnings.push('One or more publishers could not be retrieved. No replacement headlines were generated.');
  if (scope === 'all' && feeds.some(feed => feed.origin === 'baseline')) warnings.push('KNOWN_NEWS_INCIDENT_SUBSET_NOT_COMPLETE_ALL_NEWS');
  return { mode, fetchedAt, scope, items, sources, warnings,
    freshness: { state: mode === 'live' ? 'fresh' : feeds.every(feed => feed.origin === 'baseline') ? 'baseline' : 'retained', checkedAt: fetchedAt,
      observedAt: sources.map(source => source.observedAt).filter((value): value is string => !!value).sort()[0] || null, reason: mode === 'live' ? null : 'LAST_KNOWN_HEADLINES_PRESERVED' } };
}

export function toRss(result: NewsResult, requestUrl: string): string {
  const origin = new URL(requestUrl).origin;
  const self = `${origin}/api/rss?scope=${result.scope}`;
  const title = result.scope === 'incident' ? 'funboy onchain analysis | Incident headlines' : 'funboy onchain analysis | Crypto headlines';
  const description = 'Original publisher headlines with source links. External reporting is separate from verified on-chain evidence.';
  const entries = result.items.map((item) => `<item><title>${xmlEscape(item.title)}</title><link>${xmlEscape(item.url)}</link><guid isPermaLink="true">${xmlEscape(item.url)}</guid><source url="${xmlEscape(NEWS_SOURCES.find((source) => source.id === item.sourceId)!.url)}">${xmlEscape(item.publisher)}</source>${item.publishedAt ? `<pubDate>${new Date(item.publishedAt).toUTCString()}</pubDate>` : ''}<category>${xmlEscape(item.category)}</category><description>${xmlEscape(`Headline from ${item.publisher}. Read the original publisher for the complete report.`)}</description></item>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${xmlEscape(title)}</title><link>${xmlEscape(origin)}</link><description>${xmlEscape(description)}</description><language>en</language><lastBuildDate>${new Date(result.fetchedAt).toUTCString()}</lastBuildDate><ttl>2</ttl><atom:link href="${xmlEscape(self)}" rel="self" type="application/rss+xml"/>${entries}</channel></rss>`;
}
