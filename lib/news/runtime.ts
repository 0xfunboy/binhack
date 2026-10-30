import { getKnownNewsFeed } from '../known-baseline';
import { scheduleRefresh } from '../live/background';
import { readObservation, writeObservation } from '../live/observations';
import { NEWS_SOURCES } from './sources';
import { getNews, getStoredFeed, getStoredNews, newsNeedsRefresh, restoreStoredFeed, seedNewsResult, validateStoredFeed } from './service';
import type { NewsResult, NewsScope } from './types';

let seeded = false;
let persistenceWarnings: string[] = [];

/** Per-publisher durable observations survive both provider outages and Worker replacement. */
export async function getRetainedNews(scope: NewsScope): Promise<NewsResult> {
  if (!seeded) { seedNewsResult(getKnownNewsFeed('incident')); seeded = true; }
  const loaded = await Promise.all(NEWS_SOURCES.map(async source => {
    try {
      const observation = await readObservation('news-publisher', source.id, value => validateStoredFeed(value, source.id));
      if (observation) restoreStoredFeed(observation.value, source.id);
      return { sourceId: source.id, revision: observation?.revision ?? null, canWrite: true };
    } catch { return { sourceId: source.id, revision: null, canWrite: false }; }
  }));
  const value = getStoredNews(scope);
  value.warnings.push(...persistenceWarnings);
  if (loaded.some(source => !source.canWrite)) value.warnings.push('DURABLE_NEWS_READ_UNAVAILABLE_BASELINE_OR_MEMORY_PRESERVED');
  if (newsNeedsRefresh()) scheduleRefresh('news-publishers', async () => {
    const refreshed = await getNews('all', true);
    const writes = await Promise.allSettled(loaded.map(async source => {
      if (!source.canWrite || refreshed.sources.find(status => status.id === source.sourceId)?.status !== 'ok') return;
      const feed = getStoredFeed(source.sourceId);
      if (feed) await writeObservation('news-publisher', source.sourceId, feed, source.revision);
    }));
    persistenceWarnings = writes.flatMap((result, index) => result.status === 'rejected' ? [`DURABLE_NEWS_WRITE_UNAVAILABLE_OR_CONFLICT:${loaded[index].sourceId}`] : []);
  }, 15_000);
  return value;
}
