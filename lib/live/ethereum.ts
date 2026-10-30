import { addressTopic, decimal, hex, isAddress, isHash, topicAddress } from '../chain/codec';
import { TOPICS } from '../chain/config';
import { ChainError, errorCode, type RpcTransport } from '../chain/rpc';
import type { RpcBlock, RpcLog } from '../chain/types';
import { balanceResult, multicall, nativeBalanceCall, tokenBalanceCall } from './multicall';
import type { TokenIdentity } from './registry';
import { boundedMapSet, integer, list, record, unique, usd } from './utils';
import type { LiveBlock, LiveEvent, LiveToken, LiveWallet } from './types';

export const SWAP_V2 = '0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822';
export const SWAP_V3 = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
const FACTORY_V2 = '0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f';
const FACTORY_V3 = '0x1f98431c8ad98523631ae4a59f267346ea31f984';
interface SwapVenue { venue: string; pool: string; token0: string; token1: string }
const poolCache = new Map<string, SwapVenue>();
const timestamps = new Map<number, { hash: string; timestamp: string }>();

export async function latestBlock(rpc: RpcTransport): Promise<LiveBlock> {
  if (BigInt(await rpc<string>('eth_chainId', [])) !== BigInt(1)) throw new ChainError('WRONG_CHAIN');
  const block = await rpc<RpcBlock>('eth_getBlockByNumber', ['latest', false]);
  if (!isHash(block.hash)) throw new ChainError('INVALID_LIVE_BLOCK');
  const number = integer(Number(BigInt(block.number))); if (number === null) throw new ChainError('INVALID_LIVE_BLOCK');
  const value: LiveBlock = { number, hash: block.hash.toLowerCase(), timestamp: new Date(Number(BigInt(block.timestamp)) * 1000).toISOString(), finality: 'latest' };
  rpc.pin?.({ ...value, finality: 'explorer-unverified' });
  boundedMapSet(timestamps, number, { hash: value.hash, timestamp: value.timestamp }, 300);
  return value;
}
export function baseEvent(hash: string): LiveEvent {
  return { id: hash, chain: 'ethereum', txHash: hash, blockNumber: null, blockHash: null, timestamp: null, logIndex: null,
    from: null, to: null, wallet: null, asset: 'ETH', tokenAddress: null, decimals: 18, amount: '0', rawAmount: '0', usd: null,
    classification: 'transfer', sourceClassification: null, verification: 'verified', evidence: [], source: 'ethereum-json-rpc',
    explorerUrl: `https://etherscan.io/tx/${hash}`, confirmations: null, warnings: ['LATEST_BLOCKS_CAN_REORGANIZE'] };
}
export function decodeTransfer(log: RpcLog, registry: Map<string, TokenIdentity>, subjects: Set<string>, head: number, prices: Map<string | null, number | null>): LiveEvent | null {
  if (log.removed || !isHash(log.transactionHash) || !isHash(log.blockHash) || !isAddress(log.address) || log.topics.length !== 3 || log.topics[0]?.toLowerCase() !== TOPICS.Transfer || !/^0x[0-9a-fA-F]{64}$/.test(log.data)) return null;
  let from: string, to: string, blockNumber: number, index: number;
  try { from = topicAddress(log.topics[1]); to = topicAddress(log.topics[2]); blockNumber = Number(BigInt(log.blockNumber)); index = Number(BigInt(log.logIndex)); } catch { return null; }
  if (!Number.isSafeInteger(blockNumber) || !Number.isSafeInteger(index) || blockNumber < 0 || blockNumber > head || (!subjects.has(from) && !subjects.has(to))) return null;
  const raw = BigInt(log.data); if (raw === BigInt(0)) return null;
  const address = log.address.toLowerCase(), identity = registry.get(address);
  const canonical = identity?.canonical === true;
  const amount = decimal(raw, identity?.decimals ?? 0);
  return { ...baseEvent(log.transactionHash.toLowerCase()), id: `${log.transactionHash.toLowerCase()}:log:${index}`, from, to, wallet: subjects.has(from) ? from : to,
    tokenAddress: address, asset: canonical ? identity!.symbol : `UNKNOWN ${address.slice(0, 8)}`, decimals: identity?.decimals ?? null,
    amount, rawAmount: raw.toString(), usd: canonical ? usd(amount, prices.get(address) ?? null) : null,
    blockNumber, blockHash: log.blockHash.toLowerCase(), logIndex: index, confirmations: head - blockNumber + 1,
    verification: canonical ? 'verified' : 'unverified', evidence: ['erc20-transfer-log', canonical ? 'canonical-token-contract' : 'unrecognized-token-contract'],
    warnings: canonical ? ['LATEST_BLOCKS_CAN_REORGANIZE'] : ['TOKEN_IDENTITY_UNVERIFIED_NO_VALUATION', 'ERC20_LOG_IS_NOT_NATIVE_ETH', 'LATEST_BLOCKS_CAN_REORGANIZE'] };
}

interface TraceFrame { type?: string; action?: { from?: string; to?: string; value?: string; callType?: string; address?: string; refundAddress?: string; balance?: string }; error?: string; traceAddress?: number[]; transactionHash?: string; blockNumber?: number; blockHash?: string }
/** Ignore inherited msg.value on delegatecall/callcode and all descendants of a reverted call. */
export function decodeNativeTraces(raw: unknown, subjects: Set<string>, hash: string, block: { number: number; hash: string }, head: number): LiveEvent[] {
  const rows = list(raw).map(value => record(value)) as TraceFrame[];
  const paths = new Set(rows.filter(r => Array.isArray(r.traceAddress) && r.traceAddress.every(n => Number.isSafeInteger(n) && n >= 0)).map(r => JSON.stringify(r.traceAddress)));
  const failures = rows.filter(r => r.error && Array.isArray(r.traceAddress)).map(r => r.traceAddress!);
  return rows.flatMap(row => {
    if (!Array.isArray(row.traceAddress) || !row.traceAddress.every(n => Number.isSafeInteger(n) && n >= 0) || row.error || failures.some(path => path.length <= row.traceAddress!.length && path.every((n, i) => n === row.traceAddress![i]))) return [];
    for (let length = 0; length < row.traceAddress.length; length++) if (!paths.has(JSON.stringify(row.traceAddress.slice(0, length)))) return [];
    const call = row.type === 'call' && row.action?.callType === 'call';
    const suicide = row.type === 'suicide';
    if (!call && !suicide) return [];
    const from = (suicide ? row.action?.address : row.action?.from)?.toLowerCase();
    const to = (suicide ? row.action?.refundAddress : row.action?.to)?.toLowerCase();
    const value = suicide ? row.action?.balance : row.action?.value;
    if (!isAddress(from) || !isAddress(to) || !value || !/^0x[0-9a-fA-F]+$/.test(value) || (!subjects.has(from) && !subjects.has(to))) return [];
    const amount = BigInt(value); if (amount <= BigInt(0)) return [];
    return [{ ...baseEvent(hash), id: `${hash}:native:${row.traceAddress.join('.') || 'root'}`, from, to, wallet: subjects.has(from) ? from : to,
      rawAmount: amount.toString(), amount: decimal(amount), blockNumber: block.number, blockHash: block.hash,
      confirmations: head - block.number + 1, evidence: ['native-value-trace', 'successful-trace-ancestors'] }];
  });
}
export function nativeTraceComplete(raw: unknown) {
  if (!Array.isArray(raw) || !raw.length || !raw.some(value => Array.isArray(record(value).traceAddress) && (record(value).traceAddress as unknown[]).length === 0)) return false;
  const paths = new Set(raw.map(value => JSON.stringify(record(value).traceAddress)));
  return raw.every(value => {
    const row = record(value), action = record(row.action);
    if (!Array.isArray(row.traceAddress) || !row.traceAddress.every(n => Number.isSafeInteger(n) && n >= 0)) return false;
    if (row.traceAddress.length && !paths.has(JSON.stringify(row.traceAddress.slice(0, -1)))) return false;
    if (row.type === 'call' && (!isAddress(action.from) || !isAddress(action.to) || !/^0x[0-9a-fA-F]+$/.test(String(action.value)) || !['call', 'staticcall', 'delegatecall', 'callcode'].includes(String(action.callType)))) return false;
    if (row.type === 'suicide' && (!isAddress(action.address) || !isAddress(action.refundAddress) || !/^0x[0-9a-fA-F]+$/.test(String(action.balance)))) return false;
    if (row.type === 'create' && !row.error && /^0x[0-9a-fA-F]+$/.test(String(action.value)) && BigInt(String(action.value)) > BigInt(0)) return false;
    return ['call', 'create', 'suicide', 'reward'].includes(String(row.type));
  });
}

export async function eventTimes(rpc: RpcTransport, events: LiveEvent[], maxBlocks = 8) {
  const needed = unique(events.filter(e => e.blockNumber !== null && !e.timestamp).map(e => e.blockNumber!)).slice(0, maxBlocks);
  for (const number of needed) {
    let value = timestamps.get(number);
    const expected = events.find(e => e.blockNumber === number)?.blockHash;
    if (!value || expected && value.hash !== expected) {
      try { const block = await rpc<RpcBlock>('eth_getBlockByNumber', [hex(number), false]);
        value = { hash: block.hash.toLowerCase(), timestamp: new Date(Number(BigInt(block.timestamp)) * 1000).toISOString() };
        boundedMapSet(timestamps, number, value, 300);
      } catch { continue; }
    }
    for (const event of events) if (event.blockNumber === number && (!event.blockHash || event.blockHash === value.hash)) event.timestamp = value.timestamp;
  }
}

/** Confirms the pool through the factory's registry, not a spoofable Swap event alone. */
export async function verifiedSwapVenue(rpc: RpcTransport, logs: RpcLog[], blockNumber: number): Promise<SwapVenue | null> {
  const candidates = logs.filter(l => [SWAP_V2, SWAP_V3].includes(l.topics[0]?.toLowerCase()) && isAddress(l.address)).slice(0, 2);
  for (const log of candidates) {
    const address = log.address.toLowerCase(); if (poolCache.has(address)) return poolCache.get(address)!;
    const results = await multicall(rpc, ['0xc45a0155', '0x0dfe1681', '0xd21220a7', '0xddca3f43'].map(data => ({ target: address, data })), blockNumber);
    if (!results[0] || !results[1] || !results[2]) continue;
    let factory: string, token0: string, token1: string;
    try { factory = topicAddress(results[0]); token0 = topicAddress(results[1]); token1 = topicAddress(results[2]); } catch { continue; }
    const v2 = factory === FACTORY_V2 && log.topics[0].toLowerCase() === SWAP_V2;
    const v3 = factory === FACTORY_V3 && log.topics[0].toLowerCase() === SWAP_V3 && results[3] && /^0x[0-9a-fA-F]{64}$/.test(results[3]);
    if (!v2 && !v3) continue;
    const data = (v2 ? '0xe6a43905' : '0x1698ee82') + addressTopic(token0).slice(2) + addressTopic(token1).slice(2) + (v3 ? results[3]!.slice(2) : '');
    const registered = await rpc<string>('eth_call', [{ to: factory, data }, hex(blockNumber)]);
    if (topicAddress(registered) !== address) continue;
    const venue = { venue: v2 ? 'Uniswap V2' : 'Uniswap V3', pool: address, token0, token1 }; boundedMapSet(poolCache, address, venue, 100); return venue;
  }
  return null;
}

export function classifySwap(events: LiveEvent[], subjects: Set<string>, venue: SwapVenue | null, logs: RpcLog[] = []) {
  if (!venue) return events;
  for (const wallet of subjects) {
    const net = new Map<string, { raw: bigint; event: LiveEvent }>();
    for (const event of events) {
      if (event.verification !== 'verified' || event.decimals === null || event.rawAmount === null || (event.from !== wallet && event.to !== wallet)) continue;
      const key = event.tokenAddress || 'native'; const current = net.get(key) || { raw: BigInt(0), event };
      current.raw += BigInt(event.rawAmount) * (BigInt(event.to === wallet ? 1 : 0) - BigInt(event.from === wallet ? 1 : 0)); net.set(key, current);
    }
    const inputs = [...net.values()].filter(n => n.raw < BigInt(0)); const outputs = [...net.values()].filter(n => n.raw > BigInt(0));
    if (inputs.length !== 1 || outputs.length !== 1) continue;
    const input = inputs[0], output = outputs[0];
    const event = events.find(e => e.from === wallet && e.to === venue.pool && [venue.token0, venue.token1].includes(e.tokenAddress || '') && e.tokenAddress === input.event.tokenAddress && e.verification === 'verified');
    const outputToken = input.event.tokenAddress === venue.token0 ? venue.token1 : venue.token0;
    const outputEvent = events.find(e => e.to === wallet && e.tokenAddress === output.event.tokenAddress && e.verification === 'verified');
    const poolInput = events.filter(e => e.from === wallet && e.to === venue.pool && e.tokenAddress === input.event.tokenAddress && e.verification === 'verified').reduce((n, e) => n + BigInt(e.rawAmount || 0), BigInt(0));
    const poolOutput = events.filter(e => e.from === venue.pool && e.to === wallet && e.tokenAddress === outputToken && e.verification === 'verified').reduce((n, e) => n + BigInt(e.rawAmount || 0), BigInt(0));
    const direct = outputEvent?.from === venue.pool && outputEvent.tokenAddress === outputToken && poolOutput === output.raw;
    const wrapped = outputToken === '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2' && outputEvent?.tokenAddress === null && logs.some(l =>
      l.address.toLowerCase() === outputToken && l.topics[0]?.toLowerCase() === TOPICS.Transfer && l.topics.length === 3 && topicAddress(l.topics[1]) === venue.pool && topicAddress(l.topics[2]) === outputEvent.from && BigInt(l.data) === output.raw)
      && logs.some(l => l.address.toLowerCase() === outputToken && l.topics[0]?.toLowerCase() === TOPICS.Withdrawal && l.topics[1] && topicAddress(l.topics[1]) === outputEvent.from && BigInt(l.data) === output.raw);
    if (event && poolInput === -input.raw && (direct || wrapped)) { event.classification = 'swap'; event.swap = { inputAsset: input.event.asset, inputAmount: decimal(-input.raw, input.event.decimals!),
      inputUsd: event.usd === null || !Number(event.amount) ? null : Number(decimal(-input.raw, input.event.decimals!)) * event.usd / Number(event.amount), priceOrigin: event.usd === null ? null : 'reference-feed-price-estimate', outputAsset: output.event.asset,
      outputAmount: decimal(output.raw, output.event.decimals!), venue: venue.venue, evidence: 'factory-registered-pool-linked-input-and-output' }; event.evidence.push('factory-registered-swap-pool', 'linked-wallet-pool-transfer-path'); }
  }
  return events;
}

export interface ReceiptProof { events: LiveEvent[]; warnings: string[]; nativeComplete: boolean; blockNumber: number; blockHash: string; timestamp: string | null }
export async function proveEthereumTransaction(rpc: RpcTransport, hash: string, registry: Map<string, TokenIdentity>, subjects: Set<string>, head: number, prices: Map<string | null, number | null>, includeNative = true): Promise<ReceiptProof> {
  const [receiptRaw, txRaw] = await Promise.all([rpc<unknown>('eth_getTransactionReceipt', [hash]), rpc<unknown>('eth_getTransactionByHash', [hash])]);
  const receipt = record(receiptRaw), tx = record(txRaw);
  if (receipt.transactionHash !== hash || tx.hash !== hash || !isHash(receipt.blockHash) || receipt.blockHash !== tx.blockHash || !/^0x[0-9a-fA-F]+$/.test(String(receipt.blockNumber))) throw new ChainError('TRANSACTION_RECEIPT_MISMATCH');
  const blockNumber = Number(BigInt(String(receipt.blockNumber))), blockHash = receipt.blockHash.toLowerCase();
  if (blockNumber > head) throw new ChainError('TRANSACTION_NEWER_THAN_CHECKPOINT');
  if (receipt.status !== '0x1') return { events: [], warnings: ['TRANSACTION_REVERTED'], nativeComplete: true, blockNumber, blockHash, timestamp: null };
  const logs = list(receipt.logs) as RpcLog[];
  let events = logs.flatMap(log => {
    if (log.transactionHash !== hash || log.blockHash?.toLowerCase() !== blockHash || Number(BigInt(log.blockNumber)) !== blockNumber) return [];
    const event = decodeTransfer(log, registry, subjects, head, prices); return event ? [event] : [];
  });
  const warnings: string[] = [];
  const from = typeof tx.from === 'string' ? tx.from.toLowerCase() : null, to = typeof tx.to === 'string' ? tx.to.toLowerCase() : null;
  if (isAddress(from) && isAddress(to) && /^0x[0-9a-fA-F]+$/.test(String(tx.value)) && (subjects.has(from) || subjects.has(to)) && BigInt(String(tx.value)) > BigInt(0)) {
    const rawAmount = BigInt(String(tx.value)).toString(); const amount = decimal(rawAmount);
    events.push({ ...baseEvent(hash), id: `${hash}:native:root`, from, to, wallet: subjects.has(from) ? from : to, rawAmount, amount, usd: usd(amount, prices.get(null) ?? null),
      blockNumber, blockHash, confirmations: head - blockNumber + 1, evidence: ['transaction-value', 'successful-receipt'] });
  }
  let nativeComplete = false;
  if (includeNative) try {
    const traces = await rpc<unknown>('trace_transaction', [hash]);
    const native = decodeNativeTraces(traces, subjects, hash, { number: blockNumber, hash: blockHash }, head);
    for (const event of native) { event.usd = usd(event.amount, prices.get(null) ?? null); if (!events.some(e => e.id === event.id)) events.push(event); }
    nativeComplete = nativeTraceComplete(traces);
    if (!nativeComplete) warnings.push('NATIVE_CREATE_OR_MALFORMED_TRACE_COVERAGE_INCOMPLETE');
  } catch (error) { warnings.push('INTERNAL_ETH_COVERAGE_UNAVAILABLE', errorCode(error)); }
  try { events = classifySwap(events, subjects, await verifiedSwapVenue(rpc, logs, blockNumber), logs); }
  catch (error) { warnings.push('SWAP_CLASSIFICATION_UNCONFIRMED', errorCode(error)); }
  await eventTimes(rpc, events, 1);
  const timestamp = events.find(e => e.timestamp)?.timestamp || null;
  return { events, warnings: unique(warnings), nativeComplete, blockNumber, blockHash, timestamp };
}

export function reconcileClaim(claim: LiveEvent, proof: ReceiptProof): LiveEvent {
  const matched = proof.events.find(e => e.verification === 'verified' && e.chain === claim.chain && e.tokenAddress === claim.tokenAddress && e.from === claim.from && (!claim.to || e.to === claim.to) && e.asset.toUpperCase() === claim.asset.toUpperCase() && Math.abs(Number(e.amount) - Number(claim.amount)) <= Math.max(1e-9, Number(claim.amount) * 1e-10));
  if (matched) return { ...matched, sourceClassification: claim.sourceClassification };
  const fakeNative = claim.asset.toUpperCase() === 'ETH' && proof.events.some(e => e.tokenAddress !== null && e.from === claim.from && (!claim.to || e.to === claim.to));
  if (!fakeNative && proof.events.some(e => e.verification === 'unverified' && e.from === claim.from && e.tokenAddress === claim.tokenAddress)) return { ...claim, verification: 'unverified', usd: null, warnings: ['TOKEN_IDENTITY_UNVERIFIED_NO_VALUATION'] };
  if (fakeNative || proof.nativeComplete || claim.asset.toUpperCase() !== 'ETH') return { ...claim, blockNumber: proof.blockNumber, blockHash: proof.blockHash, timestamp: proof.timestamp || claim.timestamp,
    verification: 'rejected', classification: 'unknown', usd: null, evidence: ['receipt-cross-check'], warnings: [fakeNative ? 'FAKE_NATIVE_ETH_ERC20_LOG' : 'CLAIM_NOT_SUPPORTED_BY_TRANSACTION_EVIDENCE'] };
  return { ...claim, warnings: [...claim.warnings, 'NATIVE_ETH_PROOF_INCOMPLETE'] };
}

export async function refreshWalletBalances(rpc: RpcTransport, wallets: LiveWallet[], block: LiveBlock, registry: Map<string, TokenIdentity>) {
  const targets: { wallet: LiveWallet; index: number | null; address: string | null; decimals: number; call: { target: string; data: string } }[] = [];
  for (const wallet of wallets.slice(0, 100)) {
    targets.push({ wallet, index: wallet.holdings.findIndex(h => !h.tokenAddress), address: null, decimals: 18, call: nativeBalanceCall(wallet.address) });
    for (let index = 0; index < wallet.holdings.length; index++) {
      const holding = wallet.holdings[index], identity = holding.tokenAddress ? registry.get(holding.tokenAddress) : undefined;
      if (holding.tokenAddress && identity?.canonical) targets.push({ wallet, index, address: holding.tokenAddress, decimals: identity.decimals, call: tokenBalanceCall(wallet.address, holding.tokenAddress) });
    }
  }
  const warnings: string[] = [];
  for (let start = 0; start < Math.min(targets.length, 320); start += 120) {
    const group = targets.slice(start, start + 120);
    let results: (string | null)[];
    try { results = await multicall(rpc, group.map(t => t.call), block.number); }
    catch (error) { warnings.push('BALANCE_REFRESH_PARTIAL', errorCode(error)); break; }
    results.forEach((raw, index) => {
      const target = group[index], balance = balanceResult(raw, target.decimals); if (!balance) { warnings.push('TOKEN_BALANCE_READ_FAILED'); return; }
      const existing = target.index !== null && target.index >= 0 ? target.wallet.holdings[target.index] : null;
      const holding = { asset: existing?.asset || 'ETH', tokenAddress: target.address, amount: balance.amount, rawAmount: balance.rawAmount, decimals: target.decimals,
        usd: usd(balance.amount, existing?.priceUsd ?? null), priceUsd: existing?.priceUsd ?? null, priceOrigin: existing?.priceOrigin || null,
        verification: 'verified' as const, observedAt: block.timestamp };
      if (target.index !== null && target.index >= 0) target.wallet.holdings[target.index] = holding; else target.wallet.holdings.push(holding);
      target.wallet.observedAt = block.timestamp;
    });
  }
  for (const wallet of wallets) {
    wallet.verification = wallet.holdings.length && wallet.holdings.every(h => h.verification === 'verified') ? 'verified' : 'source-reported';
    wallet.totalUsd = wallet.holdings.some(h => h.usd !== null) ? wallet.holdings.reduce((sum, h) => sum + (h.usd || 0), 0) : null;
  }
  if (targets.length > 320) warnings.push('BALANCE_TARGET_LIMIT_REACHED');
  return unique(warnings);
}

export async function scanEthereum(rpc: RpcTransport, subjects: Set<string>, registry: Map<string, TokenIdentity>, prices: Map<string | null, number | null>, block: LiveBlock, fromBlock: number) {
  const warnings: string[] = [], events: LiveEvent[] = [];
  let logsComplete = false, nativeComplete = false;
  try {
    const logs = await rpc<RpcLog[]>('eth_getLogs', [{ address: [...registry.values()].filter(t => t.canonical && (prices.has(t.address) || t.symbol === 'WETH')).map(t => t.address), topics: [TOPICS.Transfer, [...subjects].map(addressTopic)], fromBlock: hex(fromBlock), toBlock: hex(block.number) }]);
    if (!Array.isArray(logs) || logs.length > 2000) throw new ChainError('LIVE_LOG_LIMIT');
    for (const log of logs) {
      const event = decodeTransfer(log, registry, subjects, block.number, prices);
      if (event && event.blockNumber! >= fromBlock && subjects.has(event.from!)) events.push(event);
    }
    logsComplete = true;
  } catch (error) { warnings.push('LIVE_ERC20_SCAN_INCOMPLETE', errorCode(error)); }
  try {
    const rows = await rpc<TraceFrame[]>('trace_filter', [{ fromBlock: hex(fromBlock), toBlock: hex(block.number), fromAddress: [...subjects], count: 120 }]);
    if (!Array.isArray(rows)) throw new ChainError('LIVE_TRACE_RESPONSE_INVALID');
    const positives = rows.filter(r => r.type === 'call' && r.action?.callType === 'call' && isAddress(r.action?.from) && subjects.has(r.action.from.toLowerCase()) && /^0x[0-9a-fA-F]+$/.test(r.action?.value || '') && BigInt(r.action!.value!) > BigInt(0) && isHash(r.transactionHash) && Number.isSafeInteger(r.blockNumber) && r.blockNumber! >= fromBlock && r.blockNumber! <= block.number);
    const hashes = unique(positives.map(r => r.transactionHash!)).slice(0, 4);
    for (const hash of hashes) {
      const sample = positives.find(r => r.transactionHash === hash)!;
      const [full, receiptRaw] = await Promise.all([rpc<unknown>('trace_transaction', [hash]), rpc<unknown>('eth_getTransactionReceipt', [hash])]);
      const receipt = record(receiptRaw);
      if (receipt.status !== '0x1' || receipt.transactionHash !== hash || !isHash(receipt.blockHash) || Number(BigInt(String(receipt.blockNumber))) !== sample.blockNumber) { warnings.push('TRACE_RECEIPT_MISMATCH'); continue; }
      if (!nativeTraceComplete(full)) warnings.push('NATIVE_CREATE_OR_MALFORMED_TRACE_COVERAGE_INCOMPLETE');
      const native = decodeNativeTraces(full, subjects, hash, { number: sample.blockNumber!, hash: receipt.blockHash }, block.number);
      for (const event of native) if (subjects.has(event.from!)) { event.usd = usd(event.amount, prices.get(null) ?? null); events.push(event); }
    }
    nativeComplete = rows.length < 120 && unique(positives.map(r => r.transactionHash!)).length <= 4 && !warnings.length && !rows.some(row => ['suicide', 'create'].includes(row.type || ''));
    if (!nativeComplete) warnings.push('LIVE_NATIVE_TRACE_PAGE_LIMIT');
  } catch (error) { warnings.push('LIVE_NATIVE_SCAN_INCOMPLETE', errorCode(error)); }
  await eventTimes(rpc, events, 5);
  return { events, complete: logsComplete && nativeComplete, logsComplete, nativeComplete, warnings: unique(warnings) };
}

export function reportedTokenTotals(tokens: LiveToken[]) {
  const sum = (key: 'heldUsd' | 'reportedInitialUsd') => tokens.some(t => t[key] !== null) ? tokens.reduce((n, token) => n + (token[key] || 0), 0) : null;
  return { held: sum('heldUsd'), initial: sum('reportedInitialUsd') };
}
