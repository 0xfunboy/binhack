import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
const moduleAt = name => import(pathToFileURL(`${process.env.LIVE_TEST_BUILD}/${name}.js`));
const eth = await moduleAt('live/ethereum');
const abi = await moduleAt('live/multicall');
const btc = await moduleAt('live/bitcoin');
const registry = await moduleAt('live/registry');
const reference = await moduleAt('live/reference');
const walletApi = await moduleAt('live/wallet');
const service = await moduleAt('live/service');
const liveRpc = await moduleAt('live/rpc');
const { addressTopic } = await moduleAt('chain/codec');
const { TOPICS } = await moduleAt('chain/config');
const a = '0x' + '1'.repeat(40), b = '0x' + '2'.repeat(40), pool = '0x' + '3'.repeat(40);
const usdt = '0xdac17f958d2ee523a2206206994597c13d831ec7', weth = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const hash = '0x' + 'a'.repeat(64), blockHash = '0x' + 'b'.repeat(64);
const identities = registry.tokenRegistry(reference.seedReference().tokens);
const prices = new Map([[usdt, 1], [null, 2000]]);
const subjects = new Set([a]);
const log = (options = {}) => ({ address: usdt, topics: [TOPICS.Transfer, addressTopic(a), addressTopic(b)], data: '0x' + (123456789012345678901234n).toString(16).padStart(64, '0'), transactionHash: hash, blockHash, blockNumber: '0x64', logIndex: '0x2', ...options });
const word = n => BigInt(n).toString(16).padStart(64, '0');
function results(values) {
  // ABI fixture for (bool,bytes)[]: return offset; count; offsets relative to element head; tuples.
  let offset = values.length * 32; const offsets = [], tuples = [];
  for (const value of values) { const tuple = word(value !== null ? 1 : 0) + word(64) + word(value === null ? 0 : 32) + (value === null ? '' : word(value)); offsets.push(word(offset)); tuples.push(tuple); offset += tuple.length / 2; }
  return '0x' + word(32) + word(values.length) + offsets.join('') + tuples.join('');
}

test('canonical ERC20 decoding preserves integer precision and does not call a transfer a sale', () => {
  const event = eth.decodeTransfer(log(), identities, subjects, 105, prices);
  assert.equal(event.rawAmount, '123456789012345678901234'); assert.equal(event.amount, '123456789012345678.901234'); assert.equal(event.asset, 'USDT'); assert.equal(event.classification, 'transfer'); assert.equal(event.verification, 'verified');
});
test('fake ETH emitting contract remains unrecognized and has no dollar valuation', () => {
  const event = eth.decodeTransfer(log({ address: '0x6dcb3cb5348fb46be4ff54d5e863d119dba683f0' }), identities, subjects, 105, prices);
  assert.equal(event.verification, 'unverified'); assert.match(event.asset, /^UNKNOWN/); assert.equal(event.usd, null); assert.notEqual(event.tokenAddress, null);
  const claim = { ...event, id: 'reported', asset: 'ETH', tokenAddress: null, verification: 'source-reported' };
  const checked = eth.reconcileClaim(claim, { events: [event], nativeComplete: false, blockNumber: 100, blockHash, timestamp: null, warnings: [] });
  assert.equal(checked.verification, 'rejected'); assert.ok(checked.warnings.includes('FAKE_NATIVE_ETH_ERC20_LOG'));
});
test('removed, future, non-subject and non-ERC20 logs cannot enter the verified graph', () => {
  assert.equal(eth.decodeTransfer(log({ removed: true }), identities, subjects, 105, prices), null);
  assert.equal(eth.decodeTransfer(log({ blockNumber: '0xff' }), identities, subjects, 105, prices), null);
  assert.equal(eth.decodeTransfer(log({ topics: [TOPICS.Transfer, addressTopic(b), addressTopic(pool)] }), identities, subjects, 105, prices), null);
  assert.equal(eth.decodeTransfer(log({ topics: [TOPICS.Transfer, addressTopic(a), addressTopic(b), '0x' + '0'.repeat(64)] }), identities, subjects, 105, prices), null);
});
test('native traces exclude delegatecall, reverted ancestors and malformed coverage', () => {
  const frame = (path, callType = 'call', error) => ({ type: 'call', traceAddress: path, action: { from: a, to: b, value: '0x1', callType }, error });
  const traces = [frame([], 'call'), frame([0], 'delegatecall'), frame([1], 'call', 'Reverted'), frame([1, 0])];
  const events = eth.decodeNativeTraces(traces, subjects, hash, { number: 100, hash: blockHash }, 101);
  assert.equal(events.length, 1); assert.equal(events[0].rawAmount, '1');
  assert.equal(eth.nativeTraceComplete({}), false); assert.equal(eth.nativeTraceComplete([frame([1])]), false);
  assert.equal(eth.nativeTraceComplete([frame([]), { type: 'create', traceAddress: [0], action: { value: '0x1' } }]), false);
});
test('one genuine swap elsewhere in a transaction does not classify unrelated wallet transfers', () => {
  const input = { ...eth.baseEvent(hash), id: 'input', from: a, to: b, wallet: a, asset: 'USDT', tokenAddress: usdt, decimals: 6, rawAmount: '1000000', amount: '1' };
  const output = { ...eth.baseEvent(hash), id: 'output', from: b, to: a, wallet: a, asset: 'WETH', tokenAddress: weth, decimals: 18, rawAmount: '10', amount: '0.00000000000000001' };
  eth.classifySwap([input, output], subjects, { venue: 'Uniswap V3', pool, token0: usdt, token1: weth }, []);
  assert.equal(input.classification, 'transfer');
});
test('self-transfers do not create an artificial incoming swap leg', () => {
  const input = { ...eth.baseEvent(hash), from: a, to: pool, asset: 'USDT', tokenAddress: usdt, decimals: 6, rawAmount: '1000000', amount: '1' };
  const self = { ...eth.baseEvent(hash), id: 'self', from: a, to: a, asset: 'WETH', tokenAddress: weth, decimals: 18, rawAmount: '10', amount: '0.00000000000000001' };
  eth.classifySwap([input, self], subjects, { venue: 'Uniswap V3', pool, token0: usdt, token1: weth }, []);
  assert.equal(input.classification, 'transfer');
});
test('multicall ABI handles failed entries and rejects invalid offsets/counts', () => {
  assert.deepEqual(abi.decodeAggregate3(results([5n, null, 9n]), 3), ['0x' + word(5), null, '0x' + word(9)]);
  assert.throws(() => abi.decodeAggregate3(results([5n]), 2));
  assert.throws(() => abi.decodeAggregate3('0x' + word(9999999) + word(0), 0));
  assert.equal(abi.encodeAggregate3([{ target: a, data: '0x70a08231' + addressTopic(b).slice(2) }]).slice(0, 10), '0x82ad56cb');
});
test('wallet native-balance insertion does not overwrite ERC20 holdings', async () => {
  const wallet = { address: a, holdings: [{ asset: 'USDT', tokenAddress: usdt, decimals: 6, amount: '0', priceUsd: 1 }, { asset: 'WETH', tokenAddress: weth, decimals: 18, amount: '0', priceUsd: 2000 }], verification: 'unverified' };
  await eth.refreshWalletBalances(async () => results([3000000000000000000n, 123000000n, 2000000000000000000n]), [wallet], { number: 100, timestamp: '2026-10-30T01:00:00.000Z' }, identities);
  assert.equal(wallet.holdings.find(h => h.tokenAddress === usdt).amount, '123');
  assert.equal(wallet.holdings.find(h => h.tokenAddress === weth).amount, '2');
  assert.equal(wallet.holdings.find(h => h.tokenAddress === null).amount, '3');
});
test('Bitcoin multi-input transactions emit each output once and no invented source allocation', () => {
  const aa = 'bc1q0mtc2f5agpkvlq6hhahmfr3hlr55kyfjhl2mnm', bb = 'bc1qm34lsc65zpw79lxes69zkqmk6ee3ewf0j77s3h';
  const events = btc.decodeBitcoinTransaction({ txid: 'a'.repeat(64), status: { confirmed: true, block_height: 973732, block_time: 1793305206 }, vin: [{ prevout: { scriptpubkey_address: aa } }, { prevout: { scriptpubkey_address: bb } }], vout: [{ scriptpubkey_address: aa, value: 100 }, { scriptpubkey_address: bb, value: 200 }] }, aa);
  assert.equal(events.length, 2); assert.equal(events.reduce((n, e) => n + BigInt(e.rawAmount), 0n), 300n); assert.ok(events.every(e => e.from === null));
});
test('wallet cursor is scoped to address and malformed cursors fail closed', () => {
  const cursor = walletApi.encodeWalletCursor({ v: 1, address: a, token: { index: 5, block_number: 100 }, native: 2, internal: null, toBlock: 100 });
  assert.equal(walletApi.decodeWalletCursor(cursor, a).native, 2); assert.throws(() => walletApi.decodeWalletCursor(cursor, b)); assert.throws(() => walletApi.decodeWalletCursor('not-a-cursor', a));
});
test('reference data remains source-reported and unknown-token holdings cannot gain a USD price', () => {
  const data = reference.normalizeReference({ wallets: [{ a, eth: 1 }], stack: [{ addr: b, sym: 'ETH', held: 100, dec: 18, price: 1000, held_usd: 100000 }], history: [{ hash, wa: a, to: b, ts: '2026-10-30T01:00:00Z', sym: 'ETH', amt: 100, kind: 'Sell (DEX)' }] });
  assert.equal(data.tokens[0].priceUsd, null); assert.equal(data.tokens[0].heldUsd, null); assert.equal(data.events[0].classification, 'unknown'); assert.equal(data.events[0].verification, 'source-reported'); assert.equal(data.events[0].rawAmount, null);
});
test('activity buckets count swaps once per transaction and separate reported claims', () => {
  const now = Date.parse('2026-10-30T01:10:00Z'), base = { ...eth.baseEvent(hash), timestamp: '2026-10-30T01:01:00Z', classification: 'swap' };
  const buckets = service.activityBuckets([base, { ...base, id: '2' }, { ...base, id: '3', verification: 'source-reported' }], now);
  assert.equal(buckets.reduce((n, b) => n + b.verifiedSwaps, 0), 1); assert.equal(buckets.reduce((n, b) => n + b.reportedEvents, 0), 1);
});
test('a missing intermediate trace cannot promote a child transfer as verified', () => {
  const rows = [{ type: 'call', traceAddress: [], action: { from: a, to: b, callType: 'call', value: '0x0' } }, { type: 'call', traceAddress: [0, 0], action: { from: a, to: b, callType: 'call', value: '0x1' } }];
  assert.equal(eth.decodeNativeTraces(rows, subjects, hash, { number: 100, hash: blockHash }, 101).length, 0);
  assert.equal(eth.nativeTraceComplete(rows), false);
});
test('pool swap valuation cannot include a separate payment in the same input token', () => {
  const make = (id, from, to, tokenAddress, rawAmount, decimals) => ({ ...eth.baseEvent(hash), id, from, to, tokenAddress, rawAmount, decimals, amount: String(Number(rawAmount) / 10 ** decimals), asset: tokenAddress === usdt ? 'USDT' : 'WETH' });
  const poolInput = make('pool', a, pool, usdt, '90000000', 6), unrelated = make('other', a, b, usdt, '10000000', 6), output = make('out', pool, a, weth, '1000000000000000000', 18);
  eth.classifySwap([poolInput, unrelated, output], subjects, { venue: 'Uniswap V3', pool, token0: usdt, token1: weth }, []);
  assert.equal(poolInput.classification, 'transfer');
});
test('live default uses public dRPC while an explicit operator endpoint always wins', async () => {
  const fetchBefore = globalThis.fetch, rpcBefore = process.env.ETHEREUM_RPC_URL, alchemyBefore = process.env.ALCHEMY_API_KEY; const urls = [];
  globalThis.fetch = async (url) => { urls.push(String(url)); return Response.json({ jsonrpc: '2.0', id: 1, result: '0x1' }); };
  try {
    delete process.env.ETHEREUM_RPC_URL; delete process.env.ALCHEMY_API_KEY;
    await liveRpc.createLiveRpc()('eth_chainId', []);
    process.env.ETHEREUM_RPC_URL = 'https://operator.example/private';
    await liveRpc.createLiveRpc()('eth_chainId', []);
    assert.deepEqual(urls, ['https://eth.drpc.org', 'https://operator.example/private']);
  } finally { globalThis.fetch = fetchBefore; if (rpcBefore === undefined) delete process.env.ETHEREUM_RPC_URL; else process.env.ETHEREUM_RPC_URL = rpcBefore; if (alchemyBefore === undefined) delete process.env.ALCHEMY_API_KEY; else process.env.ALCHEMY_API_KEY = alchemyBefore; }
});

await import('./persistence.test.mjs');
await import('./retention.test.mjs');
