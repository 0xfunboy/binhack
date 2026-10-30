import type { FeedDefinition } from './types';

// Fetch destinations are fixed. A visitor cannot make this server request another URL.
export const NEWS_SOURCES: readonly FeedDefinition[] = [
  {
    id: 'aave-governance',
    label: 'Aave governance',
    url: 'https://governance.aave.com/latest.rss',
    category: 'protocol',
    allowedHosts: ['governance.aave.com'],
  },
  {
    id: 'coindesk',
    label: 'CoinDesk',
    url: 'https://www.coindesk.com/arc/outboundfeeds/rss',
    category: 'media',
    allowedHosts: ['coindesk.com', 'www.coindesk.com'],
  },
  {
    id: 'decrypt',
    label: 'Decrypt',
    url: 'https://decrypt.co/feed',
    category: 'media',
    allowedHosts: ['decrypt.co', 'www.decrypt.co'],
  },
];

export const SOCIAL_SOURCES = [
  { id: 'funboy', label: 'funboy', handle: '@funb0tnft', url: 'https://x.com/funb0tnft', role: 'publisher' },
  { id: 'binance', label: 'Binance', handle: '@binance', url: 'https://x.com/binance', role: 'exchange' },
  { id: 'zachxbt', label: 'ZachXBT', handle: '@zachxbt', url: 'https://x.com/zachxbt', role: 'researcher' },
  { id: 'peckshield', label: 'PeckShield', handle: '@peckshield', url: 'https://x.com/peckshield', role: 'security' },
] as const;
