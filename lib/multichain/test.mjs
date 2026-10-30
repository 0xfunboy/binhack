// Run: node lib/multichain/test.mjs. Add --live to inspect the fixed public seeds.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
const directory = await mkdtemp(path.join(tmpdir(), 'funboy-multichain-tests-'));
try {
  await writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
  for (const name of ['types', 'common', 'config', 'merge', 'validation', 'public-rpc', 'solana', 'xrp', 'tron', 'service']) {
    const source = await readFile(new URL(`./${name}.ts`, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText.replace(/from ['"](.\/[^'".]+)['"]/g, "from '$1.js'");
    await writeFile(path.join(directory, `${name}.js`), compiled);
  }
  const load = name => import(pathToFileURL(path.join(directory, `${name}.js`)).href);
  const c = await load('common'), publicRpc = await load('public-rpc'), tron = await load('tron'), sol = await load('solana'), xrp = await load('xrp'), service = await load('service');
  const merge = await load('merge'), validation = await load('validation'), config = await load('config');
  const tronSubject = 'TG5iBMQPrDzJJAUM8GMVBf1hRaJ1wvzsGi';
  assert.equal(await c.tronHex(tronSubject), '41430b9b4a60d18affe500b731a97b5aa622c7863f');
  assert.equal(await c.tronBase58(await c.tronHex(tronSubject)), tronSubject);
  await assert.rejects(() => c.tronHex(tronSubject.slice(0, -1) + 'h'));
  assert.equal(c.rawInteger(Number.MAX_SAFE_INTEGER + 1), null);
  assert.equal(c.units('970551167951801', 9), '970551.167951801');
  assert.equal(c.units('233461943100050', 6), '233461943.10005');
  const hash = 'a'.repeat(64);
  const transfer = { txID: hash, blockNumber: 87544668, block_timestamp: 1793307369000, ret: [{ contractRet: 'SUCCESS' }], raw_data: { contract: [{ type: 'TransferContract', parameter: { value: { owner_address: await c.tronHex(tronSubject), to_address: '4190f8dfb1c5e5ebb29dcfbb66d7649fbde6a7293e', amount: 2000000 } } }] } };
  const native = await tron.decodeTronNative(transfer, tronSubject);
  assert.equal(native[0].amount, '2'); assert.equal(native[0].asset, 'TRX');
  const trc10 = structuredClone(transfer); trc10.raw_data.contract[0].type = 'TransferAssetContract';
  assert.deepEqual(await tron.decodeTronNative(trc10, tronSubject), [], 'Spoof TRC10 stablecoin is not TRX.');
  const failed = structuredClone(transfer); failed.ret[0].contractRet = 'REVERT';
  assert.deepEqual(await tron.decodeTronNative(failed, tronSubject), []);
  const receipt = { id: hash, blockNumber: 87544668, blockTimeStamp: 1793307369000, receipt: { result: 'SUCCESS' }, log: [{ address: 'a614f803b6fd780986a42c78ec9c7f77e6ded13c', topics: ['ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', '0'.repeat(24) + '430b9b4a60d18affe500b731a97b5aa622c7863f', '0'.repeat(24) + '90f8dfb1c5e5ebb29dcfbb66d7649fbde6a7293e'], data: BigInt('200000000000000').toString(16).padStart(64, '0') }] };
  const token = await tron.decodeTronReceipt(receipt, hash, tronSubject);
  assert.equal(token[0].amount, '200000000'); assert.equal(token[0].asset, 'USDT'); assert.equal(token[0].logIndex, 0);
  const fake = structuredClone(receipt); fake.log[0].address = '1'.repeat(40);
  assert.deepEqual(await tron.decodeTronReceipt(fake, hash, tronSubject), [], 'Arbitrary emitting contract cannot become canonical USDT.');

  const solSubject = 'AffzFDKZbyMiU11zmVBoAqD25ugpr7xoWWyRyGigBEaU';
  const solFrom = '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9';
  const signature = c.base58Encode(new Uint8Array(64).fill(2));
  const transaction = { slot: 463190356, blockTime: 1793342882, meta: { err: null }, transaction: { signatures: [signature], message: { accountKeys: [solSubject], instructions: [{ programId: '11111111111111111111111111111111', parsed: { type: 'transfer', info: { source: solFrom, destination: solSubject, lamports: 1 } } }] } } };
  assert.equal(sol.decodeSolanaTransaction(transaction, signature, solSubject)[0].amount, '0.000000001');
  assert.equal(sol.decodeSolanaTransaction(transaction, signature, solSubject)[0].classification, 'transfer');
  assert.equal(sol.decodeSolanaTransaction(transaction, signature, solSubject, 'https://fallback.test')[0].source, 'https://fallback.test');
  const mentioned = structuredClone(transaction); mentioned.transaction.message.instructions[0].parsed.info.destination = solFrom;
  assert.deepEqual(sol.decodeSolanaTransaction(mentioned, signature, solSubject), [], 'Readonly address mention is not a transfer.');
  const spoofProgram = structuredClone(transaction); spoofProgram.transaction.message.instructions[0].programId = solSubject;
  assert.deepEqual(sol.decodeSolanaTransaction(spoofProgram, signature, solSubject), []);
  const solFailed = structuredClone(transaction); solFailed.meta.err = { InstructionError: [0, 'failure'] };
  assert.deepEqual(sol.decodeSolanaTransaction(solFailed, signature, solSubject), []);

  const xrpSubject = 'rK21t6nGLy4MNDqhvy3pGwcLFy25qgfzMx';
  const payment = { validated: true, meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1234567', TransactionIndex: 1 }, tx: { hash, TransactionType: 'Payment', Account: 'rNU4eAowPuixS5ZCWaRL72UUeKgxcKExpK', Destination: xrpSubject, Amount: '999999999999', date: 846619760, ledger_index: 107986754 } };
  assert.equal(xrp.decodeXrpTransaction(payment, xrpSubject)[0].amount, '1.234567', 'Use delivered amount, not requested maximum.');
  assert.equal(xrp.decodeXrpTransaction(payment, xrpSubject, 'https://fallback.test')[0].source, 'https://fallback.test');
  const check = structuredClone(payment); check.tx.TransactionType = 'CheckCreate'; assert.deepEqual(xrp.decodeXrpTransaction(check, xrpSubject), []);
  const issued = structuredClone(payment); issued.meta.delivered_amount = { currency: 'USD', value: '100' }; assert.deepEqual(xrp.decodeXrpTransaction(issued, xrpSubject), []);
  const crossCurrency = structuredClone(payment); crossCurrency.tx.SendMax = { currency: 'USD', value: '100' }; assert.deepEqual(xrp.decodeXrpTransaction(crossCurrency, xrpSubject), []);
  assert.throws(() => service.parseMultichainQuery('https://test/api/multichain?chain=tron&chain=solana&address=x'));
  assert.throws(() => service.parseMultichainQuery('https://test/api/multichain?url=https://evil.test'));
  assert.throws(() => c.cursorDecode(c.cursorEncode('tron', tronSubject, {}), 'solana', solSubject));
  const originalFetch = globalThis.fetch;
  let status = 200, fetches = 0;
  globalThis.fetch = async (url, init) => {
    fetches++;
    if (init?.redirect === 'error') throw new TypeError("Unsupported redirect mode 'error' in Workers");
    assert.equal(init?.redirect, 'manual');
    assert.equal(String(url), 'https://provider.test/balance', 'Redirect destinations must never be fetched.');
    return status === 200 ? Response.json({ balance: '12345678901234567890' }) : new Response(null, { status, headers: { location: 'https://untrusted.test/balance' } });
  };
  try {
    assert.deepEqual(await c.fetchJson('https://provider.test/balance'), { balance: '12345678901234567890' });
    for (status of [301, 302, 307, 308]) await assert.rejects(() => c.fetchJson('https://provider.test/balance'), (error) => error.code === 'PROVIDER_REDIRECT_BLOCKED');
    assert.equal(fetches, 5);
  } finally { globalThis.fetch = originalFetch; }

  // A canceled/abandoned request must not leave a global pending promise blocking the next request.
  const independent = publicRpc.createPublicRpcPool([{ id: 'one', url: 'https://independent.test' }], 0);
  let releaseFirst, independentCalls = 0;
  globalThis.fetch = async () => ++independentCalls === 1 ? new Promise(resolve => { releaseFirst = resolve; }) : Response.json({ value: 'second' });
  try {
    const first = independent.read({}, value => value, Date.now() + 1000);
    const second = await Promise.race([independent.read({}, value => value, Date.now() + 1000), new Promise((_, reject) => setTimeout(() => reject(new Error('Another request inherited abandoned I/O')), 150))]);
    assert.equal(second.value.value, 'second');
    releaseFirst(Response.json({ value: 'first' })); await first;
  } finally { globalThis.fetch = originalFetch; }

  const oldSolUrl = process.env.SOLANA_RPC_URL;
  try {
    process.env.SOLANA_RPC_URL = 'https://configured.test/?api-key=fixture-private-key';
    assert.equal(config.multichainConfig().solanaRpcUrl, process.env.SOLANA_RPC_URL);
    const configured = publicRpc.createPublicRpcPool([{ id: 'configured', url: process.env.SOLANA_RPC_URL, source: 'configured-solana-rpc' }], 0);
    globalThis.fetch = async () => Response.json({ value: '1' });
    const read = await configured.read({}, value => value, Date.now() + 1000);
    assert.equal(read.source, 'configured-solana-rpc'); assert.ok(!JSON.stringify(read).includes('fixture-private-key'));
    process.env.SOLANA_RPC_URL = 'http://unsafe.test'; assert.equal(config.multichainConfig().solanaRpcUrl, null);
  } finally { if (oldSolUrl === undefined) delete process.env.SOLANA_RPC_URL; else process.env.SOLANA_RPC_URL = oldSolUrl; globalThis.fetch = originalFetch; }

  const recorded = JSON.parse(await readFile(new URL('../data/known-multichain.json', import.meta.url), 'utf8')).data;
  const fixtures = recorded.wallets.map(wallet => ({ mode: 'snapshot', chain: wallet.chain, address: wallet.address, fetchedAt: recorded.fetchedAt, observedAt: wallet.observedAt, wallet, block: null,
    events: recorded.events.filter(event => event.chain === wallet.chain && (event.from === wallet.address || event.to === wallet.address)), frontier: [], providers: recorded.providers,
    warnings: recorded.warnings, cursor: { next: null, complete: false, fromBlock: null, toBlock: null } }));
  for (const fixture of fixtures) {
    const restored = validation.validateWalletObservation(fixture, fixture.chain, fixture.address);
    assert.deepEqual(restored.wallet.holdings.map(h => [h.asset, h.rawAmount, h.amount, h.observedAt]), fixture.wallet.holdings.map(h => [h.asset, h.rawAmount, h.amount, h.observedAt]));
    const failedRead = service.pendingMultichainWallet(fixture.chain, fixture.address, null, 'PROVIDER_TIMEOUT');
    const retained = merge.mergeWalletSnapshots(restored, failedRead);
    assert.equal(retained.wallet.holdings.length, fixture.wallet.holdings.length);
    assert.equal(retained.events.length, fixture.events.length);
    assert.equal(retained.wallet.holdings[0].observedAt, fixture.wallet.holdings[0].observedAt);
    assert.equal(retained.wallet.holdings[0].freshness.state, 'retained');
    service.restoreMultichainWallet(restored);
  }
  assert.equal(service.getStoredMultichainOverview().wallets.length, 6);
  assert.equal(service.getStoredMultichainOverview().events.length, 79);
  const oldSol = fixtures.find(fixture => fixture.chain === 'solana');
  const zero = structuredClone(oldSol); zero.mode = 'live'; zero.fetchedAt = new Date().toISOString();
  zero.wallet.holdings = [{ ...zero.wallet.holdings[0], amount: '0', rawAmount: '0', observedAt: zero.fetchedAt }];
  delete zero.wallet.holdings[0].freshness;
  const mergedZero = merge.mergeWalletSnapshots(oldSol, zero);
  assert.equal(mergedZero.wallet.holdings[0].rawAmount, '0', 'A successful zero must replace a known positive balance.');
  assert.equal(mergedZero.wallet.holdings[0].freshness.state, 'fresh');
  const differentlyCased = service.pendingMultichainWallet('solana', oldSol.address.toLowerCase());
  assert.equal(merge.mergeWalletSnapshots(oldSol, differentlyCased).wallet.holdings.length, 0, 'Solana addresses are case-sensitive.');
  const badUnits = structuredClone(fixtures[0]); badUnits.wallet.holdings[0].amount = '999';
  assert.throws(() => validation.validateWalletObservation(badUnits, badUnits.chain, badUnits.address));
  const forgedToken = structuredClone(fixtures[0]); forgedToken.events[0].tokenAddress = 'T' + 'x'.repeat(33);
  assert.throws(() => validation.validateWalletObservation(forgedToken, forgedToken.chain, forgedToken.address));
  const reversed = { ...fixtures[0].events[0], verification: 'rejected' };
  assert.equal(merge.mergeKnownEvents([fixtures[0].events[0]], [reversed])[0].verification, 'rejected', 'A newly rejected event cannot retain its old verified label.');
  console.log('Retention: all six exact baseline wallets and 79 events validate; failed reads preserve dates, successful zeros replace balances, case-sensitive identities and rejections remain intact.');
  console.log('Lifecycle/config: a second request completes while earlier I/O is unresolved; configured RPC secrets are excluded from public evidence.');
  const calls = [];
  const pool = publicRpc.createPublicRpcPool([{ id: 'primary', url: 'https://primary.test' }, { id: 'backup', url: 'https://backup.test' }], 0);
  globalThis.fetch = async (url, init) => {
    assert.equal(init.redirect, 'manual'); calls.push(String(url));
    return String(url) === 'https://primary.test' ? new Response(null, { status: 429, headers: { 'retry-after': '120' } }) : Response.json({ value: '123' });
  };
  try {
    const first = await pool.read({}, value => value, Date.now() + 1000);
    assert.equal(first.source, 'https://backup.test'); assert.equal(first.failures[0].code, 'PROVIDER_RATE_LIMITED');
    const second = await pool.read({}, value => value, Date.now() + 1000);
    assert.equal(second.failures[0].code, 'COOLDOWN_PROVIDER_RATE_LIMITED');
    assert.deepEqual(calls, ['https://primary.test', 'https://backup.test', 'https://backup.test'], 'A throttled endpoint must not be retried by the next call.');
    await assert.rejects(() => pool.read({}, value => value, Date.now() - 1), error => error.code === 'PROVIDER_TIME_BUDGET_EXCEEDED');
    assert.equal(calls.length, 3);
    assert.equal(publicRpc.rpcErrorCode('XRPL', 'noPermission'), 'XRPL_RPC_ERROR_NOPERMISSION');
    assert.equal(publicRpc.rpcErrorCode('XRPL', '<script>upstream prose</script>'), 'XRPL_RPC_RESPONSE_UNAVAILABLE');
  } finally { globalThis.fetch = originalFetch; }

  if (!process.argv.includes('--live') && !process.argv.includes('--live-fallback')) {
    globalThis.fetch = async (url, init) => {
      assert.equal(init.redirect, 'manual'); const body = JSON.parse(init.body);
      if (String(url).includes('api.mainnet-beta.solana.com')) return new Response(null, { status: 429 });
      if (String(url).includes('solana-rpc.publicnode.com')) return Response.json({ jsonrpc: '2.0', id: 1, result: body.method === 'getBalance' ? { context: { slot: 463190356 }, value: 970551167951801 } : body.method === 'getSignaturesForAddress' ? [{ signature, err: null }] : transaction });
      if (String(url).includes('s2.ripple.com')) return Response.json({ result: { status: 'error', error: 'noPermission' } });
      if (String(url).includes('s1.ripple.com')) return Response.json({ result: body.method === 'account_info' ? { status: 'success', validated: true, ledger_index: 107986754, account_data: { Account: xrpSubject, Balance: '233461943100050' } } : { status: 'success', account: xrpSubject, validated: true, transactions: [payment] } });
      throw new Error('Unexpected fallback provider');
    };
    try {
      const [solResult, xrpResult] = await Promise.all([sol.solanaWallet(solSubject, null), xrp.xrpWallet(xrpSubject, null)]);
      assert.equal(solResult.mode, 'live'); assert.equal(xrpResult.mode, 'live');
      assert.equal(solResult.wallet.holdings[0].rawAmount, '970551167951801');
      assert.equal(xrpResult.wallet.holdings[0].rawAmount, '233461943100050');
      assert.equal(solResult.events[0].source, 'https://solana-rpc.publicnode.com');
      assert.equal(xrpResult.events[0].source, 'https://s1.ripple.com:51234/');
      assert.ok(solResult.warnings.some(value => value.includes('PROVIDER_RATE_LIMITED')));
      assert.ok(xrpResult.warnings.some(value => value.includes('XRPL_RPC_ERROR_NOPERMISSION')));
      assert.ok(xrpResult.providers.every(value => value.covers.some(coverage => coverage === 'rpc:https://s1.ripple.com:51234/')));
    } finally { globalThis.fetch = originalFetch; }
  }
  console.log('Multichain: exact units, Tron checksum, native/TRC10 distinction, canonical receipt identity, failures, Solana readonly/spoof-program exclusion, XRP delivered amount, cross-currency exclusion and cursor binding passed.');
  console.log('Multichain fetch: Worker-compatible manual mode and explicit 301/302/307/308 rejection passed.');
  console.log('Public RPC fallback: bounded attempts, cooldown, deadline, sanitized error codes, exact units and actual source attribution passed.');
  if (process.argv.includes('--live-fallback')) {
    const results = await Promise.all([sol.solanaWallet(solSubject, null), xrp.xrpWallet(xrpSubject, null)]);
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), results: results.map(value => ({ chain: value.chain, mode: value.mode, holdings: value.wallet.holdings, eventCount: value.events.length, eventSources: [...new Set(value.events.map(event => event.source))], providers: value.providers, warnings: value.warnings })) }, null, 2));
    assert.ok(results.every(value => value.mode === 'live'), 'Both selected mainnet adapter reads must succeed for this live fallback smoke.');
  }
  if (process.argv.includes('--live')) {
    const result = await service.getMultichainOverview();
    console.log(JSON.stringify({ mode: result.mode, fetchedAt: result.fetchedAt, wallets: result.wallets.map(w => ({ chain: w.chain, address: w.address, attribution: w.attribution, holdings: w.holdings.map(h => ({ asset: h.asset, amount: h.amount, rawAmount: h.rawAmount, verification: h.verification })) })), events: result.events.map(e => ({ chain: e.chain, hash: e.txHash, from: e.from, to: e.to, asset: e.asset, amount: e.amount, verification: e.verification })), providers: result.providers, warnings: result.warnings }, null, 2));
    assert.ok(result.wallets.some(w => w.holdings.length), 'At least one chain provider must supply a real balance.');
    assert.ok(result.events.every(e => e.classification === 'transfer'));
  }
} finally { await rm(directory, { recursive: true, force: true }); }
