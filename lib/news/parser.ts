import type { FeedDefinition, NewsItem } from './types';

export const MAX_FEED_BYTES = 1_500_000;
const MAX_ENTRY_CHARS = 120_000;
const MAX_ENTRIES = 120;
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '-', mdash: '-', lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"',
  hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™',
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-zA-Z]{2,10});/g, (original, entity: string) => {
    if (!entity.startsWith('#')) return NAMED_ENTITIES[entity] ?? original;
    const point = entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point) : '';
  });
}

/** Plain text only. No external markup is returned to a renderer. */
export function plainText(value: string, limit = 600): string {
  let text = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  for (let pass = 0; pass < 2; pass++) {
    text = decodeEntities(text)
      .replace(/<(script|style|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<[^>]*>/g, ' ');
  }
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function field(item: string, tag: string): string {
  // Tags are internal constants, never untrusted interpolation.
  const match = item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}\\s*>`, 'i'));
  return match?.[1] ?? '';
}

export function sourceUrl(value: string, definition: FeedDefinition): string | null {
  try {
    const clean = plainText(value, 2400);
    if (!clean || clean.length > 2200) return null;
    const url = new URL(clean);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    if (!definition.allowedHosts.includes(url.hostname.toLowerCase())) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch { return null; }
}

export function isIncidentHeadline(title: string, context = ''): boolean {
  const text = `${title} ${context}`;
  return /\bbinance\b/i.test(text) && /\b(hack(?:ed|er|ers|ing)?|exploit(?:ed|s)?|breach|security|withdraw(?:al|als|s)?|suspension|incident|freeze|freezes|frozen|loss(?:es)?|stolen|theft|drain(?:ed)?|attack|recovery|liquidity|funds?|hot.wallet)\b/i.test(text);
}

export type ParsedNews = NewsItem & { incident: boolean };

/** Bounded RSS 2.0 subset for the three fixed publishers, not a general XML interpreter. */
export function parseFeed(xml: string, source: FeedDefinition, now = Date.now()): ParsedNews[] {
  if (xml.length > MAX_FEED_BYTES || /<!\s*(DOCTYPE|ENTITY)\b/i.test(xml) || !/<rss[\s>]/i.test(xml)) {
    throw new Error('INVALID_FEED');
  }
  const items: ParsedNews[] = [];
  const urls = new Set<string>();
  const expression = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = expression.exec(xml)) && count++ < MAX_ENTRIES) {
    if (match[1].length > MAX_ENTRY_CHARS) continue;
    const entry = match[1];
    const title = plainText(field(entry, 'title'), 280);
    const url = sourceUrl(field(entry, 'link'), source);
    if (!title || !url || urls.has(url)) continue;
    const rawDate = plainText(field(entry, 'pubDate') || field(entry, 'dc:date'), 100);
    const timestamp = Date.parse(rawDate);
    // A bad timestamp cannot make an item appear to be new or become the newest entry.
    if (Number.isFinite(timestamp) && timestamp > now + 10 * 60_000) continue;
    const publishedAt = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp).toISOString() : null;
    const context = plainText(field(entry, 'description'), 4000);
    urls.add(url);
    items.push({
      id: `${source.id}:${url}`, title, url, publisher: source.label, publishedAt,
      category: source.category, language: 'en', sourceId: source.id,
      incident: isIncidentHeadline(title, context),
    });
  }
  if (!/<channel[\s>]/i.test(xml)) throw new Error('INVALID_FEED');
  return items;
}

export function xmlEscape(text: string): string {
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[<>&'\"]/g, (value) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
  })[value]!);
}
