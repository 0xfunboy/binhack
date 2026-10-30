import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  getKnownLiveSnapshot, getKnownMultichainOverview, getKnownNewsFeed,
  getKnownWalletSnapshot, getKnownBaselineMetadata,
} from '../lib/known-baseline.ts';

const live = getKnownLiveSnapshot();
const multi = getKnownMultichainOverview();
const metadata = getKnownBaselineMetadata();
const nativeKey = (chain, address) => `${chain}:${chain === 'ethereum' ? address.toLowerCase() : address}`;
function decimal(raw, precision) {
  const value = BigInt(raw).toString().padStart(precision + 1, '0');
  if (!precision) return value;
  return `${value.slice(0, -precision)}.${value.slice(-precision)}`.replace(/\.?0+$/, '') || '0';
}
function exactQuantity(row) {
  if (row.rawAmount === null || row.decimals === null) return;
  assert.match(row.rawAmount, /^\d+$/);
  assert.equal(decimal(row.rawAmount, row.decimals), row.amount);
}

test('the complete dated baseline preserves broad coverage and explicit historical status', () => {
  assert.equal(live.mode, 'snapshot');
  assert.equal(live.fetchedAt, '2026-10-30T07:41:29.827Z');
  assert.equal(live.observedAt, '2026-10-30T07:41:23.000Z');
  assert.equal(live.block.number, 26304143);
  assert.equal(live.wallets.length, 32);
  assert.equal(live.tokens.length, 65);
  assert.equal(live.events.length, 1336);
  assert.equal(live.rejectedEvents.length, 3);
  assert.equal(live.secondary.bitcoin.wallets.length, 30);
  assert.equal(live.secondary.bitcoin.events.length, 40);
  assert.equal(live.secondary.hyperliquid.assets.length, 34);
  assert.equal(live.secondary.hyperliquid.observedAt, null);
  assert.equal(live.stats.verifiedEvents, live.events.filter(event => event.verification === 'verified').length);
  assert.equal(live.stats.reportedEvents, live.events.filter(event => event.verification === 'source-reported').length);
  assert.equal(new Set(live.events.map(event => event.id)).size, live.events.length);
  assert.ok(live.warnings.includes('KNOWN_BASELINE_NOT_CURRENT'));
  assert.equal(live.freshness.state, 'baseline');
  assert.ok(live.providers.every(provider => provider.state !== 'ok'));
});

test('tuple expansion preserves source uncertainty instead of inventing raw amounts', () => {
  const first = live.events[0];
  assert.equal(first.txHash, '0x0c4b02ad86a33a88c26f73fa4a9041b2c3652abeed8a913b01bbcd3ed27e617c');
  assert.equal(first.amount, '4273.125');
  assert.equal(first.sourceClassification, 'Sent out');
  assert.equal(first.verification, 'source-reported');
  assert.equal(first.classification, 'unknown');
  assert.equal(first.rawAmount, null);
  assert.equal(first.blockNumber, null);
  assert.equal(first.timestamp, '2026-10-30T07:23:59.000Z');
  for (const event of live.events.filter(event => event.id.startsWith('reference:'))) {
    assert.equal(event.verification, 'source-reported');
    assert.equal(event.rawAmount, null);
    assert.equal(event.source, 'https://binance-hack-watch.vercel.app/api/data');
    assert.ok(event.warnings.includes('TOKEN_IDENTITY_REQUIRES_RECEIPT'));
    assert.equal(event.explorerUrl, `https://etherscan.io/tx/${event.txHash}`);
  }
});

test('all three documented rejected native-asset claims are quarantined', () => {
  const claims = [
    ['0x4b1b80fd6d0210f2191b04bafdf8962bf8e4be195d0df18e5aac34291fda5b4a', '15292'],
    ['0xeccaca323cba41e33f7518193dfdf8a4563582ccb9bf806af54a75075ab5ca83', '41397.81'],
    ['0x31d59cf7f68a29bb531c3833f7badfa046b810a738c5e69b3efc2ec5b42c1137', '23314.5'],
  ];
  for (const [hash, amount] of claims) {
    assert.ok(!live.events.some(event => event.txHash === hash && event.asset === 'ETH' && event.amount === amount));
    const rejected = live.rejectedEvents.find(event => event.txHash === hash && event.amount === amount);
    assert.equal(rejected.verification, 'rejected');
    assert.equal(rejected.usd, null);
    assert.ok(rejected.warnings.includes('FAKE_NATIVE_ETH_ERC20_LOG'));
  }
  // Genuine mixed-fund custody movement is a different transaction, retained exactly.
  const genuine = live.events.find(event => event.txHash === '0x9e776556cf486ec516e12eeaf38fbd4ddd820f3f7e19cb999f9465a14c0c4673');
  assert.equal(genuine.verification, 'verified');
  assert.equal(genuine.amount, '23314.5');
  exactQuantity(genuine);
});

test('verified swaps retain exact input and output evidence without treating valuation as proceeds', () => {
  const swaps = live.events.filter(event => event.swap);
  assert.equal(swaps.length, 2);
  const wld = swaps.find(event => event.swap.inputAsset === 'WLD');
  assert.equal(wld.swap.inputAmount, '3082935.80945595');
  assert.equal(wld.swap.outputAmount, '491.353476110838785623');
  const pepe = swaps.find(event => event.swap.inputAsset === 'PEPE');
  assert.equal(pepe.swap.inputAmount, '91165466610.239038961933476072');
  assert.equal(pepe.swap.outputAmount, '166.659437264432847731');
  for (const event of swaps) {
    assert.equal(event.verification, 'verified');
    assert.ok(event.swap.evidence);
    assert.ok(event.swap.priceOrigin);
    exactQuantity(event);
  }
});

test('multichain balances remain exact, unpriced, and distinct from ownership attribution', () => {
  assert.equal(multi.mode, 'degraded');
  assert.equal(multi.wallets.length, 6);
  assert.equal(multi.events.length, 79);
  assert.deepEqual([...new Set(multi.wallets.map(wallet => wallet.chain))], ['tron', 'solana', 'xrp']);
  const sol = multi.wallets.find(wallet => wallet.chain === 'solana').holdings.find(holding => holding.asset === 'SOL');
  assert.equal(sol.rawAmount, '970551167951801');
  assert.equal(sol.decimals, 9);
  const xrp = multi.wallets.find(wallet => wallet.chain === 'xrp').holdings[0];
  assert.equal(xrp.rawAmount, '233461943100050');
  const jusdt = multi.wallets.flatMap(wallet => wallet.holdings).find(holding => holding.asset === 'jUSDT');
  assert.equal(jusdt.rawAmount, '91823873812588');
  assert.equal(jusdt.decimals, 8);
  assert.equal(jusdt.usd, null);
  for (const wallet of multi.wallets) {
    assert.equal(wallet.attribution, 'source-reported');
    assert.equal(wallet.freshness.state, 'baseline');
    for (const holding of wallet.holdings) {
      exactQuantity(holding);
      assert.equal(holding.freshness.state, 'baseline');
      assert.equal(holding.freshness.observedAt, holding.observedAt);
      assert.equal(holding.usd, null);
    }
  }
  for (const event of multi.events) exactQuantity(event);
});

test('all 68 known addresses have useful bounded snapshots and unknown addresses stay unknown', () => {
  const wallets = [...live.wallets, ...live.secondary.bitcoin.wallets, ...multi.wallets];
  const unique = new Map(wallets.map(wallet => [nativeKey(wallet.chain, wallet.address), wallet]));
  assert.equal(unique.size, 68);
  for (const wallet of unique.values()) {
    const snapshot = getKnownWalletSnapshot(wallet.chain, wallet.address);
    assert.ok(snapshot);
    assert.equal(snapshot.address, wallet.address);
    assert.equal(snapshot.mode, 'snapshot');
    assert.equal(snapshot.cursor.complete, false);
    assert.equal(snapshot.freshness.state, 'baseline');
    assert.equal(snapshot.wallet.freshness.state, 'baseline');
    assert.ok(snapshot.wallet.holdings.every(holding => holding.freshness?.state === 'baseline'));
    assert.ok(snapshot.events.every(event => event.chain === wallet.chain && event.verification !== 'rejected'));
  }
  const ethereum = getKnownWalletSnapshot('ethereum', '0x5227f603c1ee34ce3c06efe6477003bdfccb2f8c');
  assert.ok(ethereum.events.length >= 117);
  assert.equal(ethereum.wallet.observedAt, live.observedAt);
  const btc = getKnownWalletSnapshot('bitcoin', 'bc1q0mtc2f5agpkvlq6hhahmfr3hlr55kyfjhl2mnm');
  assert.ok(btc.events.length >= 22);
  assert.equal(getKnownWalletSnapshot('ethereum', '0x0000000000000000000000000000000000001234'), null);
  assert.equal(getKnownWalletSnapshot('solana', multi.wallets.find(wallet => wallet.chain === 'solana').address.toLowerCase()), null);
});

test('news keeps all dated source headlines and identifies the all-scope subset', () => {
  const news = getKnownNewsFeed('incident');
  assert.equal(news.mode, 'degraded');
  assert.equal(news.items.length, 11);
  assert.equal(news.fetchedAt, '2026-10-30T07:41:33.622Z');
  assert.ok(news.sources.every(source => source.status === 'cached' && source.observedAt));
  for (const item of news.items) {
    assert.equal(item.language, 'en');
    assert.equal(new URL(item.url).protocol, 'https:');
    assert.ok(item.publisher && item.title);
    assert.ok(item.publishedAt === null || Date.parse(item.publishedAt) <= Date.parse(metadata.capturedAt));
  }
  const all = getKnownNewsFeed('all');
  assert.equal(all.scope, 'all');
  assert.ok(all.warnings.includes('KNOWN_NEWS_INCIDENT_SUBSET_NOT_COMPLETE_ALL_NEWS'));
});

test('callers cannot mutate the baseline held for the next visitor', () => {
  const changed = getKnownLiveSnapshot();
  changed.wallets[0].holdings.length = 0;
  changed.events[0].amount = 'invented';
  assert.notEqual(getKnownLiveSnapshot().events[0].amount, 'invented');
  assert.ok(getKnownLiveSnapshot().wallets[0].holdings.length > 0);
  const news = getKnownNewsFeed();
  news.items.length = 0;
  assert.equal(getKnownNewsFeed().items.length, 11);
});

test('compact payload checksums match the manifest and contain no embedded access credentials', () => {
  let bytes = 0;
  for (const [name, expected] of Object.entries(metadata.files)) {
    const raw = readFileSync(new URL(`../lib/data/${name}`, import.meta.url));
    bytes += raw.byteLength;
    assert.equal(raw.byteLength, expected.bytes);
    assert.equal(createHash('sha256').update(raw).digest('hex'), expected.sha256);
    assert.ok(!/OAI-Sites-Authorization|Bearer\s+[A-Za-z0-9._-]{15,}|BEGIN [A-Z ]*PRIVATE KEY|"(?:apiKey|accessToken|secretKey)"\s*:/i.test(raw.toString()));
  }
  assert.ok(bytes < 650_000, `Unexpected payload expansion: ${bytes} bytes`);
  assert.ok(metadata.files['known-live.json'].bytes < 400_000);
});
