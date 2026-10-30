import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const moduleAt = name => import(pathToFileURL(`${process.env.TRACE_TEST_BUILD}/${name}.js`));
const { decimal, decodeAaveLog, decodeAccount, decodeConfiguration, decodeBool, addressTopic } = await moduleAt('codec');
const { POOL, BORROWER, GATEWAY, TOPICS, TOKENS } = await moduleAt('config');
const { blockWindow, createRpc, pinnedBlock, logsFor, ChainError, retryDelay } = await moduleAt('rpc');
const { decodeExplorerTransaction } = await moduleAt('explorer');
const { followsReceipt, traceFilterNative, earliestReceipt, traceAddress } = await moduleAt('trace');
const { api } = await moduleAt('http');
const { readAave } = await moduleAt('aave');
const word = n => BigInt(n).toString(16).padStart(64, '0');
const hash = '0x' + 'ab'.repeat(32);
async function publicEnvironment(run) {
  const previousRpc = process.env.ETHEREUM_RPC_URL, previousAlchemy = process.env.ALCHEMY_API_KEY;
  delete process.env.ETHEREUM_RPC_URL; delete process.env.ALCHEMY_API_KEY;
  try { return await run(); } finally {
    if (previousRpc === undefined) delete process.env.ETHEREUM_RPC_URL; else process.env.ETHEREUM_RPC_URL = previousRpc;
    if (previousAlchemy === undefined) delete process.env.ALCHEMY_API_KEY; else process.env.ALCHEMY_API_KEY = previousAlchemy;
  }
}

test('uint256 amounts retain all wei, without floating point conversion', () => {
  assert.equal(decimal('19762412971223783227507'), '19762.412971223783227507');
  assert.equal(decimal('60000000000000', 6), '60000000');
  assert.equal(decimal('1'), '0.000000000000000001');
});
test('Borrow event distinguishes gateway recipient from debt owner', () => {
  const log = { address: POOL, topics: [TOPICS.Borrow, addressTopic(TOKENS.WETH.address), addressTopic(BORROWER), '0x' + word(0)],
    data: '0x' + addressTopic(GATEWAY).slice(2) + word('3271426165557510562375') + word(2) + word('50000000000000000000000000'),
    blockNumber: '0x191548e', blockHash: hash, transactionHash: hash, logIndex: '0x4' };
  const decoded = decodeAaveLog(log, BORROWER);
  assert.equal(decoded.kind, 'Borrow'); assert.equal(decoded.to, GATEWAY); assert.equal(decoded.asset, 'WETH');
  assert.equal(decoded.amount, '3271.426165557510562375');
  assert.equal(decodeAaveLog({ ...log, removed: true }, BORROWER), null);
  assert.equal(decodeAaveLog({ ...log, address: BORROWER }, BORROWER), null);
  assert.equal(decodeAaveLog(log, GATEWAY), null);
});
test('zero debt has no finite health factor and USD base units use 8 decimals', () => {
  const result = decodeAccount('0x' + [6000000000000000n, 0, 0, 7800, 7500, 2n ** 256n - 1n].map(word).join(''));
  assert.equal(result.collateralUSD, 60000000); assert.equal(result.healthFactor, null); assert.equal(result.liquidationThresholdPct, 78);
});
test('reserve freeze and pause are independent flags, blacklist is separate', () => {
  const result = decodeConfiguration('0x' + word((1n << 56n) | (1n << 57n)));
  assert.equal(result.active, true); assert.equal(result.frozen, true); assert.equal(result.paused, false);
  assert.equal(decodeBool('0x' + word(0)), false);
  assert.throws(() => decodeBool('0x' + word(2)));
});
test('bounded windows page without skipping an inclusive block', () => {
  const first = blockWindow(new URLSearchParams('fromBlock=26300930&toBlock=26305000'), 26305000);
  assert.equal(first.toBlock, 26302929); assert.equal(first.nextFromBlock, 26302930); assert.equal(first.complete, false);
  assert.throws(() => blockWindow(new URLSearchParams('fromBlock=8&toBlock=4'), 10));
  assert.throws(() => blockWindow(new URLSearchParams('fromBlock=1e9'), 10));
});
test('native explorer evidence rejects reverted, zero and malformed transfers', () => {
  const row = { from: BORROWER, to: GATEWAY, hash, value: '23314500000000000000000', blockNumber: '26300959', timeStamp: '1793307755', transactionIndex: '11', isError: '0', txreceipt_status: '1' };
  assert.equal(decodeExplorerTransaction(row, false).amount, '23314.5');
  assert.equal(decodeExplorerTransaction({ ...row, isError: '1' }, false), null);
  assert.equal(decodeExplorerTransaction({ ...row, value: '0' }, false), null);
  assert.equal(decodeExplorerTransaction({ ...row, hash: 'fake' }, false), null);
  assert.equal(decodeExplorerTransaction(row, true), null); // no internal-frame identity
  assert.equal(decodeExplorerTransaction({ ...row, index: '32' }, true).id, `${hash}:internal-32`);
});
test('forward graph does not backtrace unrelated pre-receipt transfers', () => {
  assert.equal(followsReceipt({ blockNumber: 20, transactionIndex: 2 }, { block: 21, index: 1 }), false);
  assert.equal(followsReceipt({ blockNumber: 21, transactionIndex: 2 }, { block: 21, index: 1 }), true);
  assert.equal(followsReceipt({ blockNumber: 21 }, { block: 21 }), false);
  assert.equal(followsReceipt({ blockNumber: 22 }, { block: 21 }), true);
});
test('wrong-chain RPC is rejected before any Ethereum reads are trusted', async () => {
  await assert.rejects(() => pinnedBlock(async () => '0x89'), /WRONG_CHAIN/);
});
test('provider errors cannot echo API keys into API responses', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ error: { code: -32000, message: 'https://provider.example/key/secret-value rejected' } });
  try { await assert.rejects(() => createRpc('https://provider.example/key/secret-value')('eth_chainId', []), error => error.message === 'RPC_CALL_FAILED' && !String(error).includes('secret-value')); }
  finally { globalThis.fetch = originalFetch; }
});
test('delegatecall and callcode value fields do not count as ETH transfers', async () => {
  const frame = { type: 'call', action: { from: BORROWER, to: GATEWAY, value: '0xde0b6b3a7640000', callType: 'call' }, transactionHash: hash, blockNumber: 20, traceAddress: [0], transactionPosition: 3 };
  const traces = [frame, { ...frame, traceAddress: [0, 0], action: { ...frame.action, callType: 'delegatecall' } }, { ...frame, traceAddress: [0, 1], action: { ...frame.action, callType: 'callcode' } }];
  const result = await traceFilterNative(async () => traces, BORROWER, 20, 20);
  assert.equal(result.edges.length, 1); assert.equal(result.edges[0].amount, '1');
});
test('successful child frames inside a reverted ancestor are excluded', async () => {
  const child = { type: 'call', action: { from: BORROWER, to: GATEWAY, value: '0xde0b6b3a7640000', callType: 'call' }, transactionHash: hash, blockNumber: 20, traceAddress: [0, 1] };
  const parent = { ...child, traceAddress: [0], error: 'Reverted' };
  const result = await traceFilterNative(async method => method === 'trace_filter' ? [child] : [parent, child], BORROWER, 20, 20);
  assert.equal(result.edges.length, 0);
});
test('duplicate address query parameters cannot poison an evidence cache', async () => {
  let called = false;
  const response = await api(new Request(`https://example.test/api/trace?address=${BORROWER}&address=${GATEWAY}`), async () => { called = true; return {}; });
  assert.equal(response.status, 400); assert.equal(called, false); assert.equal((await response.json()).error, 'DUPLICATE_QUERY_PARAMETER');
});
test('failed event windows cannot advance a cursor past missing evidence', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    let result;
    if (request.method === 'eth_chainId') result = '0x1';
    else if (request.method === 'eth_getBlockByNumber') result = { number: '0x1915bdf', timestamp: '0x6ae42857', hash };
    else if (request.method === 'eth_getLogs') return Response.json({ error: { code: -32000, message: 'provider unavailable' } });
    else if (request.method === 'eth_call') result = request.params[0].data.startsWith('0xbf92857c') ? '0x' + [6000000000000000n, 4000000000000000n, 0, 7800, 0, 1170000000000000000n].map(word).join('') : '0x' + word(0);
    return Response.json({ jsonrpc: '2.0', id: request.id, result });
  };
  try {
    const response = await readAave(new URLSearchParams('fromBlock=100&toBlock=10000'));
    assert.equal(response.coverage.toBlock, 2099); assert.equal(response.coverage.windowComplete, false);
    assert.equal(response.coverage.nextFromBlock, null); assert.equal(response.coverage.retryFromBlock, 100);
    assert.equal(response.position.debtUSD, 40000000);
  } finally { globalThis.fetch = originalFetch; }
});
test('converging paths keep the earliest receipt rather than first discovered', () => {
  assert.equal(earliestReceipt({ address: BORROWER, block: 300, index: 2 }, { address: BORROWER, block: 210, index: 4 }).block, 210);
  assert.equal(earliestReceipt({ address: BORROWER, block: 300, index: 9 }, { address: BORROWER, block: 300, index: 4 }).index, 4);
  assert.equal(earliestReceipt({ address: BORROWER, block: 300, index: 9 }, { address: BORROWER, block: 300 }).index, undefined);
});
test('native provider results outside requested sender or block bounds are discarded', async () => {
  const frame = { type: 'call', action: { from: BORROWER, to: GATEWAY, value: '0xde0b6b3a7640000', callType: 'call' }, transactionHash: hash, blockNumber: 20, traceAddress: [0], transactionPosition: 3 };
  const traces = [{ ...frame, blockNumber: 19 }, { ...frame, action: { ...frame.action, from: GATEWAY } }];
  const result = await traceFilterNative(async () => traces, BORROWER, 20, 20);
  assert.equal(result.edges.length, 0); assert.equal(result.complete, false);
});
test('recent tracing overrides the known borrower historical default', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    const result = request.method === 'eth_chainId' ? '0x1' : request.method === 'eth_getBlockByNumber' ? { number: '0x1915bdf', timestamp: '0x6ae42857', hash } : [];
    return Response.json({ jsonrpc: '2.0', id: request.id, result });
  };
  try {
    const result = await traceAddress(new URLSearchParams('recent=1&depth=1'));
    assert.equal(result.coverage.fromBlock, Number('0x1915bdf') - 999);
    assert.equal(result.coverage.toBlock, Number('0x1915bdf'));
    assert.equal(result.coverage.complete, true);
  } finally { globalThis.fetch = originalFetch; }
});
test('JSON-RPC rate limits do not trigger recursive log-range splitting', async () => {
  const originalFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ error: { code: -32005, message: 'rate limit exceeded' } }); };
  try {
    await assert.rejects(() => logsFor(createRpc('https://configured.example'), { address: POOL, topics: [] }, 100, 1000), /RPC_RATE_LIMITED/);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = originalFetch; }
});
test('an explicit endpoint retries once and never silently changes provider', async () => {
  const originalFetch = globalThis.fetch; const urls = [];
  globalThis.fetch = async url => {
    urls.push(url);
    return urls.length === 1 ? new Response('', { status: 429, headers: { 'Retry-After': '0' } }) : Response.json({ result: '0x1' });
  };
  try { assert.equal(await createRpc('https://configured.example/secret')('eth_chainId', []), '0x1'); assert.deepEqual(urls, ['https://configured.example/secret', 'https://configured.example/secret']); }
  finally { globalThis.fetch = originalFetch; }
});
test('default failover validates Ethereum chain and pinned hash before resuming', async () => {
  await publicEnvironment(async () => {
    const originalFetch = globalThis.fetch; const calls = [];
    globalThis.fetch = async (url, options) => {
      const request = JSON.parse(options.body); calls.push([url, request.method]);
      if (url.includes('publicnode')) return new Response('', { status: 429, headers: { 'Retry-After': '0' } });
      return Response.json({ result: request.method === 'eth_chainId' ? '0x1' : request.method === 'eth_getBlockByNumber' ? { hash } : '0x' + word(1) });
    };
    try {
      const rpc = createRpc(); rpc.pin({ number: 20, hash, timestamp: null, finality: 'finalized' });
      assert.equal(await rpc('eth_call', [{ to: POOL, data: '0x1234' }, '0x14']), '0x' + word(1));
      assert.deepEqual(calls.map(x => x[1]), ['eth_call', 'eth_chainId', 'eth_getBlockByNumber', 'eth_call']);
      assert(calls.slice(1).every(x => x[0] === 'https://eth.drpc.org'));
    } finally { globalThis.fetch = originalFetch; }
  });
});
test('default failover refuses a changed canonical checkpoint', async () => {
  await publicEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      const request = JSON.parse(options.body);
      if (url.includes('publicnode')) return new Response('', { status: 429, headers: { 'Retry-After': '0' } });
      return Response.json({ result: request.method === 'eth_chainId' ? '0x1' : { hash: '0x' + 'cd'.repeat(32) } });
    };
    try {
      const rpc = createRpc(); rpc.pin({ number: 20, hash, timestamp: null, finality: 'finalized' });
      await assert.rejects(() => rpc('eth_call', [{ to: POOL }, '0x14']), /RPC_FAILOVER_BLOCK_MISMATCH/);
    } finally { globalThis.fetch = originalFetch; }
  });
});
test('default failover refuses a provider on another chain', async () => {
  await publicEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async url => url.includes('publicnode') ? new Response('', { status: 429, headers: { 'Retry-After': '0' } }) : Response.json({ result: '0x89' });
    try { await assert.rejects(() => createRpc()('eth_call', [{ to: POOL }, '0x14']), /WRONG_CHAIN/); }
    finally { globalThis.fetch = originalFetch; }
  });
});
test('finalized read rate limiting does not trigger extra latest-head calls', async () => {
  const calls = [];
  await assert.rejects(() => pinnedBlock(async method => { calls.push(method); if (method === 'eth_chainId') return '0x1'; throw new ChainError('RPC_RATE_LIMITED'); }), /RPC_RATE_LIMITED/);
  assert.deepEqual(calls, ['eth_chainId', 'eth_getBlockByNumber']);
});
test('Retry-After is capped and an exhausted deadline prevents a second attempt', async () => {
  assert.equal(retryDelay('120'), 1000); assert.equal(retryDelay('0'), 100); assert.equal(retryDelay(null), 350);
  const originalFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('', { status: 429, headers: { 'Retry-After': '120' } }); };
  try { await assert.rejects(() => createRpc('https://configured.example', { deadline: Date.now() + 20 })('eth_chainId', []), /PROVIDER_TIME_BUDGET_EXCEEDED/); assert.equal(calls, 1); }
  finally { globalThis.fetch = originalFetch; }
});
test('an unsupported default trace method can use the verified public fallback', async () => {
  await publicEnvironment(async () => {
    const originalFetch = globalThis.fetch; const calls = [];
    globalThis.fetch = async (url, options) => {
      const request = JSON.parse(options.body); calls.push([url, request.method]);
      if (url.includes('publicnode')) return Response.json({ error: { code: -32601, message: 'method not found' } });
      return Response.json({ result: request.method === 'eth_chainId' ? '0x1' : request.method === 'eth_getBlockByNumber' ? { hash } : [] });
    };
    try {
      const rpc = createRpc(); rpc.pin({ number: 20, hash, timestamp: null, finality: 'finalized' });
      assert.deepEqual(await rpc('trace_filter', [{ fromBlock: '0x14', toBlock: '0x14' }]), []);
      assert.deepEqual(calls.map(x => x[1]), ['trace_filter', 'eth_chainId', 'eth_getBlockByNumber', 'trace_filter']);
    } finally { globalThis.fetch = originalFetch; }
  });
});
