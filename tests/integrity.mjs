/**
 * Case evidence integrity gates.
 * Run: node --experimental-strip-types tests/integrity.mjs
 *
 * These tests protect the audited snapshot from transcription, rounding,
 * duplication and presentation errors. They do not independently reverify
 * Ethereum consensus or make a dated snapshot into a live data source.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { copy, locales, t, lessons, factChecks } from '../lib/i18n.ts';

const privateBytes = await readFile(new URL('../lib/data/evidence.json', import.meta.url));
const publicBytes = await readFile(new URL('../public/data/case-evidence.json', import.meta.url));
const evidence = JSON.parse(privateBytes);
const { aave } = evidence;
const BORROW_WEI = 19762412971223783227507n;
const SUPPLY_MICRO_USDT = 60000000000000n;
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const HASH = /^0x[0-9a-f]{64}$/i;
const LANGS = ['en', 'es', 'it', 'zh'];
const LESSON_IDS = ['custody', 'freeze', 'debt', 'trace', 'commingling', 'bridge'];

const verifiedRoute = [
  {
    from: '0x8d53903625b8e839b9df4bd28b0efb1cd6b8639a',
    to: '0x77edef23fbd05921c26fe29fcc3a65e14d2ac3eb',
    hash: '0x9e776556cf486ec516e12eeaf38fbd4ddd820f3f7e19cb999f9465a14c0c4673',
    amountRaw: '23314500000000000000000',
  },
  {
    from: '0x77edef23fbd05921c26fe29fcc3a65e14d2ac3eb',
    to: '0x7aa4d3029e4c6a8e916300014ad95b6d6c03bfd1',
    hash: '0x1171d7baec803ba6b62efb979e49e9dc6183235060af54570a7630e54737ceea',
    amountRaw: '41397810000000000000000',
  },
  {
    from: '0x7aa4d3029e4c6a8e916300014ad95b6d6c03bfd1',
    to: '0xccbef95633adb5cd2b5038db5a38d77e726ca263',
    hash: '0x6d7e5cde8cc83e22052eec4dd2aa4239f8f97af0630a7bc34a2f9d8ffd991996',
    amountRaw: '57891850000000000000000',
  },
  {
    from: '0xccbef95633adb5cd2b5038db5a38d77e726ca263',
    to: '0xb171ca86f82070282138352ff7111b494060c8c3',
    hash: '0x3ccb1b3b05611a5c588e32deffbbb553650a97def0e9d129540cfd9fe68e2c5a',
    amountRaw: '57891800000000000000000',
  },
  {
    from: '0xb171ca86f82070282138352ff7111b494060c8c3',
    to: '0x897c80d1a9729e94460e2bd93178bd5215158df3',
    hash: '0x2552fea8c4e4e9e9251ef4ec82ea8cfc214feda8c21e77f4ce07779b1d561fb1',
    amountRaw: '57891771307358431789637',
  },
];

function sumRaw(events) {
  return events.reduce((sum, event) => {
    assert.match(event.amountRaw, /^\d+$/, 'Amounts must remain base-10 integer strings');
    return sum + BigInt(event.amountRaw);
  }, 0n);
}

function allStrings(value, path = '') {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((entry, index) => allStrings(entry, `${path}[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, entry]) => allStrings(entry, path ? `${path}.${key}` : key));
  }
  return [];
}

function assertUnique(values, message) {
  assert.equal(new Set(values).size, values.length, message);
}

test('the downloadable evidence is byte-for-byte identical to the application snapshot', () => {
  assert.ok(privateBytes.equals(publicBytes), 'Public and internal evidence diverged');
  assert.equal(evidence.schemaVersion, 1);
  assert.equal(evidence.timezone, 'UTC');
  assert.match(evidence.researchedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.ok(Number.isFinite(Date.parse(evidence.researchedAt)));
});

test('two Aave Borrow events sum exactly to 19,762.412971223783227507 WETH', () => {
  assert.equal(aave.borrows.length, 2);
  assert.equal(sumRaw(aave.borrows), BORROW_WEI);
  assert.equal(BigInt(aave.borrowTotalWei), BORROW_WEI);
  assert.deepEqual(aave.borrows.map(event => event.hash), [
    '0x01b3406c2bcf1b9206c38dce48a9a98f9fb988438cc971f374ea5ed982e2d870',
    '0xa85ad4807b33ad63ba2b2ffbac63d913285eefe44d7e56495a4856e6374d9d5f',
  ]);
  for (const event of aave.borrows) {
    assert.equal(event.decimals, 18);
    assert.equal(event.asset, 'WETH');
    assert.equal(event.receivedAsset, 'ETH');
    assert.equal(event.from.toLowerCase(), aave.pool.toLowerCase());
    assert.equal(event.to.toLowerCase(), aave.borrower.toLowerCase());
    assert.equal(event.event.onBehalfOf.toLowerCase(), aave.borrower.toLowerCase());
    assert.equal(event.gateway.toLowerCase(), aave.gateway.toLowerCase());
    assert.equal(event.event.user.toLowerCase(), aave.gateway.toLowerCase());
    assert.equal(event.event.reserve.toLowerCase(), '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2');
    assert.equal(event.event.topic0, '0xb3d084820fb1a9decffb176436bd02558d15fac9b0ddfed8c465bc7359d7dce0');
  }
  assert.equal(aave.firstBorrowBlock, Math.min(...aave.borrows.map(event => event.block)));
  assert.equal(aave.lastBorrowBlock, Math.max(...aave.borrows.map(event => event.block)));
});

test('two supply events total exactly 60M USDT without converting raw units through floating point', () => {
  assert.equal(aave.supplies.length, 2);
  assert.equal(sumRaw(aave.supplies), SUPPLY_MICRO_USDT);
  assert.equal(BigInt(aave.supplyTotalUSDT) * 10n ** 6n, SUPPLY_MICRO_USDT);
  assert.deepEqual(aave.supplies.map(event => event.amountRaw), ['10000000000000', '50000000000000']);
  for (const event of aave.supplies) {
    assert.equal(event.asset, 'USDT');
    assert.equal(event.decimals, 6);
    assert.equal(event.from.toLowerCase(), aave.borrower.toLowerCase());
    assert.equal(event.to.toLowerCase(), aave.pool.toLowerCase());
  }
});

test('the five-hop ETH route preserves exact hashes, addresses and integer amounts', () => {
  assert.equal(aave.forwardRoute.length, 5);
  assert.deepEqual(aave.forwardRoute.map(({ from, to, hash, amountRaw }) => ({ from, to, hash, amountRaw })), verifiedRoute);
  assert.deepEqual(aave.routeAddresses, [verifiedRoute[0].from, ...verifiedRoute.map(event => event.to)]);
  assert.equal(aave.forwardRoute[0].from, aave.borrower);
  for (let index = 0; index < aave.forwardRoute.length; index++) {
    const event = aave.forwardRoute[index];
    assert.equal(event.asset, 'ETH');
    assert.equal(event.decimals, 18);
    if (index > 0) {
      const prior = aave.forwardRoute[index - 1];
      assert.equal(event.from, prior.to, `Route discontinuity at hop ${index + 1}`);
      assert.ok(event.block > prior.block, 'Route blocks must advance');
      assert.ok(Date.parse(event.timestamp) > Date.parse(prior.timestamp), 'Route timestamps must advance');
    }
  }
  assert.ok(aave.forwardRoute[0].block > aave.lastBorrowBlock, 'Forward route must follow the borrow events');
});

test('primary event rows have no duplicates and retain resolvable transaction evidence', () => {
  // Timeline references are intentionally excluded: a summary may refer back to
  // a primary event, but primary transaction rows must not double-count it.
  const events = [...aave.supplies, ...aave.borrows, ...aave.forwardRoute, ...aave.otherInflows];
  assertUnique(events.map(event => event.hash.toLowerCase()), 'Duplicate transaction in selected primary events');
  assertUnique(events.filter(event => event.id).map(event => event.id), 'Duplicate primary event ID');
  for (const event of events) {
    assert.match(event.hash, HASH);
    assert.match(event.from, ADDRESS);
    assert.match(event.to, ADDRESS);
    assert.ok(Number.isFinite(Date.parse(event.timestamp)), `Invalid event timestamp: ${event.hash}`);
    assert.ok(event.timestamp.endsWith('Z'), 'All primary event times must explicitly use UTC');
    assert.equal(event.evidenceUrl, `https://etherscan.io/tx/${event.hash}`);
    assert.match(event.amountRaw, /^\d+$/);
    assert.ok(BigInt(event.amountRaw) > 0n);
  }
  assertUnique(evidence.timeline.filter(event => event.hash).map(event => event.hash), 'Duplicate timeline transaction');
});

test('mixed onward transfers are larger than the borrowing and explicitly flagged as mixed', () => {
  for (const event of aave.forwardRoute) {
    assert.ok(BigInt(event.amountRaw) > BORROW_WEI, 'Expected mixed transfer exceeds Aave-origin amount');
    assert.match(event.attribution, /mixed/i, 'Mixed funds attribution was removed');
    assert.match(event.attribution, /not.*all.*borrowed/i, 'Do not label the whole onward balance as borrowed');
  }
  const firstOutflow = aave.forwardRoute[0];
  const earlierOtherInflows = aave.otherInflows.filter(event => event.to === aave.borrower && Date.parse(event.timestamp) < Date.parse(firstOutflow.timestamp));
  assert.ok(earlierOtherInflows.length > 0, 'Evidence for other funds before the first outflow is missing');
  assert.ok(earlierOtherInflows.some(event => event.hash === '0x121cd104644b775c8a8c990c5871f79872cf7ebc5f03b93d3a8562f2c48262b2' && BigInt(event.amountRaw) === 3552000000000000000000n), 'Documented 3,552 ETH inflow is missing');
  // This is a selected-event snapshot, not a complete account ledger. Small
  // pre-existing balances and transaction fees prevent a closed reconciliation.
});

test('metric and claim source references resolve and historical scope limitations remain explicit', () => {
  const sourceIds = new Set(evidence.sources.map(source => source.id));
  const sourcesById = new Map(evidence.sources.map(source => [source.id, source]));
  const primaryEventsByHash = new Map([...aave.supplies, ...aave.borrows, ...aave.forwardRoute].map(event => [event.hash, event]));
  assertUnique(evidence.sources.map(source => source.id), 'Duplicate source identifier');
  for (const metric of evidence.metrics) {
    if (metric.sourceId) {
      assert.ok(sourceIds.has(metric.sourceId), `Unresolved metric source: ${metric.sourceId}`);
      const effectiveDate = metric.asOf ?? sourcesById.get(metric.sourceId)?.date;
      assert.ok(effectiveDate && Number.isFinite(Date.parse(effectiveDate)), `Missing metric reporting date: ${metric.id}`);
    } else {
      assert.equal(metric.status, 'observed_onchain', `Metric without source must link onchain evidence: ${metric.id}`);
      assert.ok(metric.hashes?.length > 0, `Metric has no transaction evidence: ${metric.id}`);
      for (const hash of metric.hashes) assert.ok(primaryEventsByHash.has(hash), `Metric references unknown event: ${hash}`);
    }
  }
  for (const claim of evidence.claims) {
    for (const id of claim.sourceIds ?? []) assert.ok(sourceIds.has(id), `Unresolved claim source: ${id}`);
  }
  assert.match(aave.latestPositionState, /historical.*live/i);
  assert.match(aave.custodyBlacklistState, /independently/i);
  assert.match(evidence.rawReferenceSnapshot.note, /without date\/timezone/i);
});

test('all four languages expose the same nonempty labels, six lessons and four fact checks', () => {
  const baseline = Object.keys(copy.en).sort();
  assert.ok(baseline.length >= 244, 'Expected complete interface dictionary');
  assert.deepEqual(Object.keys(copy).sort(), [...LANGS].sort());
  for (const lang of LANGS) {
    assert.ok(locales[lang]?.label, `Missing language label: ${lang}`);
    assert.deepEqual(Object.keys(copy[lang]).sort(), baseline, `Missing or surplus UI keys: ${lang}`);
    for (const [key, value] of Object.entries(copy[lang])) {
      assert.equal(typeof value, 'string', `${lang}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `Empty translation: ${lang}.${key}`);
      assert.equal(t(lang, key), value, `Translation lookup fell back unexpectedly: ${lang}.${key}`);
    }
    assert.deepEqual(lessons[lang].map(lesson => lesson.id), LESSON_IDS);
    assert.equal(factChecks[lang].length, 4);
    for (const lesson of lessons[lang]) {
      for (const field of ['title', 'eyebrow', 'body', 'takeaway']) assert.ok(lesson[field]?.trim(), `Incomplete lesson: ${lang}.${lesson.id}.${field}`);
    }
    for (const fact of factChecks[lang]) {
      assert.ok(['verified', 'corrected', 'unproven'].includes(fact.status));
      for (const field of ['claim', 'verdict', 'detail']) assert.ok(fact[field]?.trim(), `Incomplete fact check: ${lang}.${field}`);
    }
  }
});

test('all localized copy and published case evidence avoid the forbidden long dash', () => {
  const textTrees = { copy, lessons, factChecks, locales, evidence };
  for (const [path, text] of allStrings(textTrees)) {
    assert.ok(!text.includes('\u2014'), `Forbidden long dash in ${path}`);
  }
});
