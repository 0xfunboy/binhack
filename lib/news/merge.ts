import type { NewsItem, NewsResult, NewsSourceStatus } from './types';

/** A publisher outage retains its attributed archive; a successful empty publisher read remains empty. */
export function mergeNewsResults(previous: NewsResult | null | undefined, next: NewsResult): NewsResult {
  if (!previous || previous.scope !== next.scope) return next;
  const priorSources = new Map(previous.sources.map(source => [source.id, source]));
  const sources: NewsSourceStatus[] = [];
  const items: NewsItem[] = [];
  for (const current of next.sources) {
    const old = priorSources.get(current.id), currentItems = next.items.filter(item => item.sourceId === current.id);
    priorSources.delete(current.id);
    const usePrevious = current.status !== 'ok' && (!currentItems.length || old?.observedAt && (!current.observedAt || Date.parse(old.observedAt) > Date.parse(current.observedAt)));
    if (usePrevious && old) {
      sources.push({ ...old, status: 'cached', error: current.error, freshness: { state: 'retained', checkedAt: next.fetchedAt, observedAt: old.observedAt, reason: current.error || 'PUBLISHER_REFRESH_UNAVAILABLE' } });
      items.push(...previous.items.filter(item => item.sourceId === current.id).map(item => ({ ...item, freshness: { state: 'retained' as const, checkedAt: next.fetchedAt, observedAt: item.freshness?.observedAt || old.observedAt, reason: 'PUBLISHER_REFRESH_UNAVAILABLE' } })));
    } else { sources.push(current); items.push(...currentItems); }
  }
  for (const old of priorSources.values()) {
    sources.push({ ...old, status: 'cached', error: 'PUBLISHER_NOT_OBSERVED_IN_REFRESH', freshness: { state: 'retained', checkedAt: next.fetchedAt, observedAt: old.observedAt, reason: 'PUBLISHER_NOT_OBSERVED_IN_REFRESH' } });
    items.push(...previous.items.filter(item => item.sourceId === old.id).map(item => ({ ...item, freshness: { state: 'retained' as const, checkedAt: next.fetchedAt, observedAt: item.freshness?.observedAt || old.observedAt, reason: 'PUBLISHER_NOT_OBSERVED_IN_REFRESH' } })));
  }
  const unique = [...new Map(items.map(item => [item.url, item])).values()].sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || '')).slice(0, 30);
  const retained = sources.some(source => source.status === 'cached');
  return { ...next, items: unique, sources,
    mode: sources.every(source => source.status === 'ok') ? 'live' : sources.every(source => source.status === 'unavailable') ? 'unavailable' : 'degraded',
    freshness: { state: retained ? 'retained' : next.freshness?.state || 'fresh', checkedAt: next.fetchedAt,
      observedAt: sources.map(source => source.observedAt).filter((value): value is string => !!value).sort()[0] || null,
      reason: retained ? 'ATTRIBUTED_HEADLINES_RETAINED_WITH_ORIGINAL_DATES' : next.freshness?.reason || null },
    warnings: [...new Set([...next.warnings, ...(retained ? ['Unavailable publisher feeds retain their last known headlines and original publication times.'] : [])])],
  };
}
