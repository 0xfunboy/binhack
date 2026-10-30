import type { Freshness } from '../live/types';

export type NewsScope = 'incident' | 'all';

export type NewsItem = {
  freshness?: Freshness;
  id: string;
  title: string;
  url: string;
  publisher: string;
  publishedAt: string | null;
  category: 'protocol' | 'media';
  language: 'en';
  sourceId: string;
};

export type NewsSourceStatus = {
  freshness?: Freshness;
  id: string;
  label: string;
  url: string;
  status: 'ok' | 'cached' | 'unavailable';
  itemCount: number;
  lastPublishedAt: string | null;
  observedAt: string | null;
  error: string | null;
};

export type NewsResult = {
  freshness?: Freshness;
  mode: 'live' | 'degraded' | 'unavailable';
  fetchedAt: string;
  scope: NewsScope;
  items: NewsItem[];
  sources: NewsSourceStatus[];
  warnings: string[];
};

export type FeedDefinition = {
  id: string;
  label: string;
  url: string;
  category: 'protocol' | 'media';
  allowedHosts: readonly string[];
};
