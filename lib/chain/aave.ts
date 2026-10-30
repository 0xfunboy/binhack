import { BORROWER, INCIDENT_FROM_BLOCK, POOL, SELECTORS, SOURCES, TOKENS, TOPICS } from './config';
import { accountCall, addressTopic, callData, decodeAaveLog, decodeAccount, decodeBool, decodeConfiguration, hex, isAddress } from './codec';
import { blockWindow, ChainError, createRpc, enrichTimes, errorCode, logsFor, pinnedBlock } from './rpc';
import type { AaveEvent } from './types';

export async function readAave(params: URLSearchParams) {
  const address = (params.get('address') || BORROWER).toLowerCase();
  if (!isAddress(address)) throw new ChainError('INVALID_ADDRESS', 400);
  const rpc = createRpc(), warnings: string[] = [];
  const block = await pinnedBlock(rpc);
  const coverage = { ...blockWindow(params, block.number, address === BORROWER ? INCIDENT_FROM_BLOCK : Math.max(0, block.number - 999)), windowComplete: true, retryFromBlock: null as number | null };
  const tag = hex(block.number);
  const call = (to: string, data: string) => rpc<string>('eth_call', [{ to, data }, tag]);
  const readTasks = [
    () => call(POOL, accountCall(address)),
    () => call(TOKENS.USDT.address, callData(SELECTORS.blacklist, address)),
    () => call(TOKENS.USDT.address, callData(SELECTORS.blacklist, TOKENS.USDT.custodian)),
    () => call(POOL, callData(SELECTORS.configuration, TOKENS.USDT.address)),
    () => call(POOL, callData(SELECTORS.configuration, TOKENS.WETH.address)),
  ];
  const reads: PromiseSettledResult<string>[] = [];
  for (let i = 0; i < readTasks.length; i += 2) reads.push(...await Promise.allSettled(readTasks.slice(i, i + 2).map(run => run())));
  const value = <T>(index: number, fn: (s: string) => T): T | null => {
    const result = reads[index];
    if (result.status === 'fulfilled') { try { return fn(result.value); } catch { warnings.push(`READ_${index}_INVALID`); return null; } }
    warnings.push(`READ_${index}_${errorCode(result.reason)}`); return null;
  };
  const position = value(0, decodeAccount);
  const blacklist = { borrower: value(1, decodeBool), usdtCustodian: value(2, decodeBool), custodianAddress: TOKENS.USDT.custodian };
  const reserves = { USDT: value(3, decodeConfiguration), WETH: value(4, decodeConfiguration) };
  const filters = [
    { address: POOL, topics: [[TOPICS.Supply, TOPICS.Borrow, TOPICS.Withdraw, TOPICS.Repay], null, addressTopic(address)] },
    { address: POOL, topics: [TOPICS.Liquidation, null, null, addressTopic(address)] },
  ];
  const events: AaveEvent[] = [];
  for (const filter of filters) {
    try {
      const logs = await logsFor(rpc, filter, coverage.fromBlock, coverage.toBlock);
      for (const log of logs) {
        try { const item = decodeAaveLog(log, address); if (item) events.push(item); }
        catch { warnings.push('MALFORMED_EVENT_SKIPPED'); coverage.complete = false; coverage.windowComplete = false; coverage.nextFromBlock = null; coverage.retryFromBlock = coverage.fromBlock; }
      }
    } catch (error) { warnings.push(errorCode(error)); coverage.complete = false; coverage.windowComplete = false; coverage.nextFromBlock = null; coverage.retryFromBlock = coverage.fromBlock; }
  }
  const unique = [...new Map(events.map(e => [e.id, e])).values()].sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
  await enrichTimes(rpc, unique, warnings);
  // Confirm the pinned block hash again; do not silently mix a changed canonical branch.
  try {
    const ending = await rpc<{ hash: string }>('eth_getBlockByNumber', [tag, false]);
    if (ending.hash !== block.hash) throw new ChainError('CHAIN_REORG_RETRY');
  } catch (error) { if (error instanceof ChainError && error.code === 'CHAIN_REORG_RETRY') throw error; warnings.push('PINNED_BLOCK_RECHECK_UNAVAILABLE'); }
  return {
    mode: warnings.length ? 'degraded' : 'live', address, chainId: 1, asOf: new Date().toISOString(), block, position, blacklist, reserves,
    events: unique, coverage, warnings: [...new Set(warnings)], sources: SOURCES,
    interpretation: {
      custody: 'Supplied USDT is held by the aUSDT reserve contract. A borrower-address blacklist is distinct from a blacklist of that custodian.',
      freeze: 'Aave reserve frozen and paused flags are protocol configuration. Neither is proof that Tether blacklisted the reserve custodian.',
      eventScope: 'USDT, USDC and WETH events in the specified block window. Borrow event user is the recipient, onBehalfOf is the debt owner. A gateway can receive WETH, unwrap it and forward ETH.',
      liability: 'Borrowed asset transfers do not erase the Aave debt. Liquidation depends on current health factor and executable collateral transfers.',
    },
  };
}
