// Run: node lib/news/test.mjs. Pass --live to verify the current fixed feeds.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const directory = await mkdtemp(path.join(tmpdir(), 'funboy-news-tests-'));
try {
  await writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
  for (const name of ['types', 'sources', 'parser', 'service', 'merge']) {
    const source = await readFile(new URL(`./${name}.ts`, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText
      .replace(/from ['"](.\/[^'".]+)['"]/g, "from '$1.js'");
    await writeFile(path.join(directory, `${name}.js`), compiled);
  }
  const parser = await import(pathToFileURL(path.join(directory, 'parser.js')).href);
  const service = await import(pathToFileURL(path.join(directory, 'service.js')).href);
  const merge = await import(pathToFileURL(path.join(directory, 'merge.js')).href);
  const cold = await import(pathToFileURL(path.join(directory, 'service.js')).href + '?cold-baseline');
  const known = JSON.parse(await readFile(new URL('../data/known-news.json', import.meta.url), 'utf8')).data;
  cold.seedNewsResult(known);
  assert.equal(cold.getStoredNews('incident').items.length, 11);
  assert.ok(cold.getStoredNews('incident').items.every(item => item.freshness.state === 'baseline'));
  assert.ok(cold.getStoredNews('all').warnings.includes('KNOWN_NEWS_INCIDENT_SUBSET_NOT_COMPLETE_ALL_NEWS'));
  const { NEWS_SOURCES } = await import(pathToFileURL(path.join(directory, 'sources.js')).href);
  const source = NEWS_SOURCES[1];
  const example = `<rss version="2.0"><channel><item><title><![CDATA[Binance &amp; Aave: <b>exploit</b> update <script>bad()</script>]]></title><link>https://www.coindesk.com/news/test?utm_source=x&amp;safe=1</link><pubDate>Fri, 30 Oct 2026 05:00:00 GMT</pubDate><description>Article text should never be republished.</description></item></channel></rss>`;
  const parsed = parser.parseFeed(example, source, Date.parse('2026-10-30T06:00:00Z'));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Binance & Aave: exploit update');
  assert.equal(parsed[0].url, 'https://www.coindesk.com/news/test?safe=1');
  assert.equal(parsed[0].publishedAt, '2026-10-30T05:00:00.000Z');
  assert.equal(parsed[0].incident, true);
  assert.equal(Object.hasOwn(parsed[0], 'description'), false);
  assert.equal(parser.sourceUrl('javascript:alert(1)', source), null);
  assert.equal(parser.sourceUrl('https://coindesk.com.evil.test/a', source), null);
  assert.equal(parser.sourceUrl('https://coindesk.com@evil.test/a', source), null);
  assert.equal(parser.sourceUrl('https://user@coindesk.com/a', source), null);
  assert.equal(parser.sourceUrl('http://coindesk.com/a', source), null);
  assert.throws(() => parser.parseFeed('<!DOCTYPE x [<!ENTITY p SYSTEM "file:///etc/passwd">]><rss><channel/></rss>', source));
  assert.throws(() => parser.parseFeed('x'.repeat(parser.MAX_FEED_BYTES + 1), source));
  assert.equal(parser.parseFeed(example.replace('</channel>', example.match(/<item>[\s\S]*<\/item>/)[0] + '</channel>'), source, Date.parse('2026-10-30T06:00:00Z')).length, 1);
  assert.equal(parser.parseFeed(example, source, Date.parse('2026-10-29T00:00:00Z')).length, 0);
  assert.equal(parser.isIncidentHeadline('Unrelated exchange suffers hack'), false);
  assert.equal(parser.isIncidentHeadline('Bitcoin hits a new high', 'Binance says withdrawals paused after a security incident.'), true);
  assert.equal(service.newsScope(new Request('https://test.test/api/news?scope=all')), 'all');
  assert.equal(service.newsScope(new Request('https://test.test/api/news?scope=all&scope=incident')), null);
  assert.equal(service.newsScope(new Request('https://test.test/api/news?url=https://evil.test')), null);
  const result = { mode: 'live', fetchedAt: '2026-10-30T06:00:00Z', scope: 'incident', items: parsed, sources: [], warnings: [] };
  const rss = service.toRss(result, 'https://site.test/api/rss');
  assert.ok(rss.includes('Binance &amp; Aave: exploit update'));
  assert.ok(!rss.includes('Article text'));
  assert.ok(!rss.includes('<script>'));
  console.log('News parser: URL allowlist, plain text, entity rejection, bounded input, deduplication, dates, incident filter, query validation and RSS escaping passed.');

  if (process.argv.includes('--live')) {
    const live = await service.getNews('incident');
    console.log(JSON.stringify({ ...live, items: live.items.map(({ title, publisher, publishedAt, url }) => ({ title, publisher, publishedAt, url })) }, null, 2));
    assert.notEqual(live.mode, 'unavailable', 'At least one fixed publisher must be reachable for the live smoke check.');
    assert.ok(live.items.every((item) => !Object.hasOwn(item, 'description')));
  } else {
    const originalFetch = globalThis.fetch;
    let fetches = 0;
    globalThis.fetch = async (url, init) => {
      fetches++;
      if (init?.redirect === 'error') throw new TypeError("Unsupported redirect mode 'error' in Workers");
      assert.equal(init?.redirect, 'manual', 'Workers-compatible manual mode must preserve the no-redirect boundary.');
      assert.ok(NEWS_SOURCES.some((source) => source.url === String(url)), 'Never follow a redirect to a new fetch target.');
      if (String(url).includes('decrypt.co')) return new Response(null, { status: 302, headers: { location: 'https://untrusted.test/feed' } });
      const body = String(url).includes('aave.com') ? example.replaceAll('www.coindesk.com', 'governance.aave.com') : example;
      return new Response(body);
    };
    try {
      const live = await service.getNews('incident');
      assert.equal(live.mode, 'degraded');
      assert.equal(live.sources.find((item) => item.id === 'decrypt').status, 'unavailable');
      assert.equal(live.sources.find((item) => item.id === 'decrypt').error, 'FEED_REDIRECT_BLOCKED');
      assert.equal(live.items.length, 2);
      assert.ok(live.items.every((item) => !Object.hasOwn(item, 'incident') && !Object.hasOwn(item, 'description')));
      await service.getNews('all');
      assert.equal(fetches, 3, 'Scopes must share a bounded cache rather than refetching.');
      console.log('News service: Worker-compatible fetch, redirect rejection, explicit source error, no fabricated replacement, private filter field removed and shared cache passed.');

      const originalNow = Date.now, oldDate = live.items[0].publishedAt;
      try {
        Date.now = () => originalNow() + 2 * 60 * 60 * 1000;
        globalThis.fetch = async () => new Response(null, { status: 503 });
        const outage = await service.getNews('incident', true);
        assert.equal(outage.items.length, 2, 'A long outage must not erase the last known attributed headlines.');
        assert.equal(outage.items[0].publishedAt, oldDate);
        assert.ok(outage.items.every(item => item.freshness.state === 'retained'));
        assert.equal(outage.sources.find(item => item.id === source.id).observedAt, live.sources.find(item => item.id === source.id).observedAt);
        assert.equal(merge.mergeNewsResults(live, { ...outage, items: [] }).items.length, 2);
      } finally { Date.now = originalNow; }
      globalThis.fetch = async () => new Response('<rss version="2.0"><channel></channel></rss>');
      const emptySuccess = await service.getNews('incident', true);
      assert.equal(emptySuccess.mode, 'live');
      assert.equal(emptySuccess.items.length, 0);
      assert.equal(merge.mergeNewsResults(live, emptySuccess).items.length, 0, 'Successful empty publisher feeds must replace old results.');
      const stored = service.getStoredFeed(source.id);
      assert.deepEqual(service.validateStoredFeed(stored, source.id).items, []);
      assert.throws(() => service.validateStoredFeed({ ...stored, items: [{ ...parsed[0], url: 'https://evil.test/fake' }] }, source.id));
      console.log('News retention: publisher outages longer than 30 minutes preserve original dates; successful empty feeds, source URL revalidation and client merges passed.');
    } finally { globalThis.fetch = originalFetch; }
  }
} finally { await rm(directory, { recursive: true, force: true }); }
