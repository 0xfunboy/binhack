import { pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';
const moduleAt = name => import(pathToFileURL(`${process.env.LIVE_TEST_BUILD}/${name}.js`));
const { createLiveEngine } = await moduleAt('live/service');
const { getKnownLiveSnapshot, getKnownWalletSnapshot } = await moduleAt('known-baseline');
const start = Date.now();
const snapshot = await createLiveEngine(getKnownLiveSnapshot()).getLiveSnapshot();
console.log(JSON.stringify({ milliseconds: Date.now() - start, mode: snapshot.mode, block: snapshot.block, stats: snapshot.stats, providers: snapshot.providers, warnings: snapshot.warnings, cursor: snapshot.cursor, swaps: snapshot.events.filter(e => e.classification === 'swap').map(e => ({ hash: e.txHash, swap: e.swap })), rejected: snapshot.rejectedEvents.slice(0, 3).map(e => ({ hash: e.txHash, warnings: e.warnings })) }, null, 2));
if (process.env.LIVE_SMOKE_OUTPUT) await writeFile(process.env.LIVE_SMOKE_OUTPUT, JSON.stringify(snapshot, null, 2));
if (process.env.LIVE_WALLET_SMOKE === '1') {
  const { inspectWallet } = await moduleAt('live/wallet');
  for (const [chain, address] of [['ethereum', '0x5227f603c1ee34ce3c06efe6477003bdfccb2f8c'], ['bitcoin', 'bc1q0mtc2f5agpkvlq6hhahmfr3hlr55kyfjhl2mnm']]) {
    const result = await inspectWallet(new URLSearchParams({ chain, address }), getKnownWalletSnapshot(chain, address));
    console.log(JSON.stringify({ inspector: chain, mode: result.mode, holdings: result.wallet.holdings.length, verifiedHoldings: result.wallet.holdings.filter(h => h.verification === 'verified').length, events: result.events.length, frontier: result.frontier.length, cursor: result.cursor, warnings: result.warnings, providers: result.providers }, null, 2));
    if (process.env.LIVE_SMOKE_OUTPUT) await writeFile(process.env.LIVE_SMOKE_OUTPUT.replace(/\.json$/, `-${chain}-wallet.json`), JSON.stringify(result, null, 2));
  }
}
