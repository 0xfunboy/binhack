import { BORROWER, GATEWAY, INCIDENT_FROM_BLOCK, LIMITS, POOL, TOKENS, TOPICS, providerConfig } from './config';
import { addressTopic, decimal, hex, isAddress, isHash, topicAddress, words } from './codec';
import { blockWindow, ChainError, createRpc, enrichTimes, errorCode, logsFor, pinnedBlock, type RpcTransport } from './rpc';
import { explorerNative } from './explorer';
import type { BlockRef, EvidenceEdge, TraceNode } from './types';

interface NativeTrace { action: { from?: string; to?: string; value?: string; address?: string; refundAddress?: string; balance?: string; callType?: string }; transactionHash: string; blockNumber: number; blockHash?: string; traceAddress?: number[]; error?: string; type: string; transactionPosition?: number }
interface AlchemyTransfer { uniqueId: string; hash: string; from: string; to: string; blockNum: string; category?: string; asset?: string; rawContract: { value: string | null; address?: string | null }; metadata?: { blockTimestamp: string } }
interface Receipt { address: string; block: number; index?: number }

export function earliestReceipt(a: Receipt, b: Receipt): Receipt {
  if (b.block < a.block) return b;
  if (a.block < b.block) return a;
  if (a.index === undefined || b.index === undefined) return { address: a.address, block: a.block };
  return b.index < a.index ? b : a;
}

export function followsReceipt(edge: EvidenceEdge, receipt: { block: number; index?: number }, seed = false) {
  if (seed) return true;
  if (edge.blockNumber < receipt.block) return false;
  if (edge.blockNumber > receipt.block) return true;
  // A same-block edge with unavailable transaction order cannot prove a forward path.
  return edge.transactionIndex !== undefined && receipt.index !== undefined && edge.transactionIndex > receipt.index;
}

async function rpcTokenEdges(rpc: RpcTransport, address: string, from: number, to: number) {
  const logs = await logsFor(rpc, { address: TOKENS.WETH.address, topics: [[TOPICS.Transfer, TOPICS.Withdrawal], addressTopic(address)] }, from, to);
  const result: EvidenceEdge[] = [];
  for (const log of logs) {
    if (log.removed) continue;
    if (!isHash(log.transactionHash) || log.address.toLowerCase() !== TOKENS.WETH.address || ![TOPICS.Transfer, TOPICS.Withdrawal].some(t => t === log.topics[0]?.toLowerCase()) || topicAddress(log.topics[1]) !== address) throw new ChainError('RPC_QUERY_FILTER_MISMATCH');
    const eventBlock = Number(BigInt(log.blockNumber));
    if (eventBlock < from || eventBlock > to) throw new ChainError('RPC_QUERY_FILTER_MISMATCH');
    const unwrap = log.topics[0].toLowerCase() === TOPICS.Withdrawal;
    const raw = BigInt(words(log.data)[0]); if (!raw) continue;
    result.push({ id: `${log.transactionHash}:${log.logIndex}`, from: topicAddress(log.topics[1]), to: unwrap ? TOKENS.WETH.address : topicAddress(log.topics[2]),
      asset: 'WETH', amount: decimal(raw), rawAmount: raw.toString(), txHash: log.transactionHash,
      blockNumber: eventBlock, blockHash: log.blockHash, logIndex: Number(BigInt(log.logIndex)),
      transactionIndex: log.transactionIndex ? Number(BigInt(log.transactionIndex)) : undefined,
      timestamp: null, kind: unwrap ? 'unwrap' : 'token-transfer', evidence: 'rpc-log', attribution: 'observed-transfer' });
  }
  return result;
}

export async function traceFilterNative(rpc: RpcTransport, address: string, from: number, to: number) {
  const traces = await rpc<NativeTrace[]>('trace_filter', [{ fromBlock: hex(from), toBlock: hex(to), fromAddress: [address], after: 0, count: LIMITS.maxEdges + 1 }]);
  if (!Array.isArray(traces)) throw new ChainError('TRACE_RESPONSE_INVALID');
  const edges: EvidenceEdge[] = [];
  let unsupportedValueFrame = false;
  let providerMismatch = false;
  // A child call can look successful even when its enclosing frame reverts.
  // Read the complete transaction tree before accepting a filtered value flow.
  const trees = new Map<string, NativeTrace[]>();
  const valueFrames = traces.filter(t => !t.error && ((t.type === 'call' && t.action.callType === 'call') || t.type === 'suicide') && BigInt(t.action.value || t.action.balance || '0x0') > BigInt(0));
  const transactionHashes = [...new Set(valueFrames.map(t => t.transactionHash).filter(isHash))];
  if (transactionHashes.length > 20) throw new ChainError('TRACE_CONTEXT_BUDGET_EXCEEDED');
  for (const hash of transactionHashes) {
    const tree = await rpc<NativeTrace[]>('trace_transaction', [hash]);
    if (!Array.isArray(tree)) throw new ChainError('TRACE_REVERT_CONTEXT_UNAVAILABLE');
    trees.set(hash, tree);
  }
  for (const trace of traces) {
    const a = trace.action, sender = (a.from || a.address)?.toLowerCase(), receiver = (a.to || a.refundAddress)?.toLowerCase();
    if (trace.type === 'call' && a.callType !== 'call') continue; // DELEGATECALL/CALLCODE inherit value; they do not transfer it.
    if (!['call', 'suicide'].includes(trace.type)) { if (BigInt(a.value || a.balance || '0x0') > BigInt(0)) unsupportedValueFrame = true; continue; }
    if (trace.error) continue;
    if (!isAddress(sender) || !isAddress(receiver) || !isHash(trace.transactionHash)) { providerMismatch = true; continue; }
    if (sender !== address || !Number.isSafeInteger(trace.blockNumber) || trace.blockNumber < from || trace.blockNumber > to) { providerMismatch = true; continue; }
    const path = trace.traceAddress || [];
    const revertedAncestor = trees.get(trace.transactionHash)?.some(parent => parent.error && (parent.traceAddress || []).every((part, i) => path[i] === part));
    if (revertedAncestor) continue;
    const raw = BigInt(a.value || a.balance || '0x0'); if (raw <= BigInt(0)) continue;
    edges.push({ id: `${trace.transactionHash}:trace-${(trace.traceAddress || []).join('.') || 'root'}`, from: sender, to: receiver, asset: 'ETH', amount: decimal(raw), rawAmount: raw.toString(),
      txHash: trace.transactionHash, blockNumber: trace.blockNumber, blockHash: trace.blockHash, transactionIndex: trace.transactionPosition,
      timestamp: null, kind: 'native-transfer', evidence: 'trace-filter', attribution: 'observed-transfer' });
  }
  return { edges, complete: traces.length <= LIMITS.maxEdges && !unsupportedValueFrame && !providerMismatch, internalETH: 'available' as const,
    warnings: [...(traces.length > LIMITS.maxEdges ? ['TRACE_RESULT_LIMIT_REACHED'] : []), ...(unsupportedValueFrame ? ['TRACE_CONTRACT_CREATION_VALUE_NOT_EXPANDED'] : []), ...(providerMismatch ? ['TRACE_QUERY_FILTER_MISMATCH'] : [])] };
}

async function alchemyNative(url: string, address: string, from: number, to: number, deadline: number) {
  const rpc = createRpc(url, { deadline });
  const result = await rpc<{ transfers: AlchemyTransfer[]; pageKey?: string }>('alchemy_getAssetTransfers', [{ fromBlock: hex(from), toBlock: hex(to), fromAddress: address,
    category: ['external', 'internal'], excludeZeroValue: true, withMetadata: true, maxCount: hex(LIMITS.maxEdges), order: 'asc' }]);
  const edges: EvidenceEdge[] = [];
  for (const item of result.transfers || []) {
    if (!isAddress(item.from) || !isAddress(item.to) || !isHash(item.hash) || !item.rawContract?.value) throw new ChainError('ALCHEMY_RESPONSE_INVALID');
    if (item.from.toLowerCase() !== address || !['external', 'internal'].includes(item.category || '') || item.rawContract.address || item.asset !== 'ETH') throw new ChainError('ALCHEMY_QUERY_FILTER_MISMATCH');
    const eventBlock = Number(BigInt(item.blockNum));
    if (eventBlock < from || eventBlock > to) throw new ChainError('ALCHEMY_QUERY_FILTER_MISMATCH');
    const raw = BigInt(item.rawContract.value);
    edges.push({ id: item.uniqueId, from: item.from.toLowerCase(), to: item.to.toLowerCase(), asset: 'ETH', amount: decimal(raw), rawAmount: raw.toString(),
      txHash: item.hash, blockNumber: eventBlock, timestamp: item.metadata?.blockTimestamp || null,
      kind: 'native-transfer', evidence: 'alchemy-transfer', attribution: 'observed-transfer' });
  }
  return { edges, complete: !result.pageKey, internalETH: 'available' as const, warnings: result.pageKey ? ['ALCHEMY_PAGE_LIMIT_REACHED_NARROW_RANGE'] : [] };
}

const labels: Record<string, string> = { [POOL]: 'Aave V3 Ethereum Core', [GATEWAY]: 'Aave WETH gateway', [TOKENS.WETH.address]: 'WETH9', [TOKENS.USDT.custodian]: 'Aave USDT reserve' };
const terminalContracts = new Set(Object.keys(labels));

export async function traceAddress(params: URLSearchParams) {
  const deadline = Date.now() + 22_000;
  const address = (params.get('address') || BORROWER).toLowerCase();
  if (!isAddress(address)) throw new ChainError('INVALID_ADDRESS', 400);
  const depth = Number(params.get('depth') || '2');
  if (!Number.isInteger(depth) || depth < 1 || depth > 3) throw new ChainError('INVALID_DEPTH', 400);
  const recent = params.get('recent') === '1';
  const config = providerConfig(), rpc = createRpc(undefined, { deadline }), warnings: string[] = [];
  let block: BlockRef, rpcAvailable = true;
  try { block = await pinnedBlock(rpc); }
  catch (error) {
    if (error instanceof ChainError && error.code === 'WRONG_CHAIN') throw error;
    rpcAvailable = false; warnings.push(errorCode(error), 'EXPLORER_ONLY_NO_CHAIN_FINALITY_CHECK', 'WETH_LOG_COVERAGE_UNAVAILABLE');
    block = { number: 99_999_999, hash: null, timestamp: null, finality: 'explorer-unverified' };
  }
  if (!rpcAvailable && recent && !params.has('fromBlock')) throw new ChainError('LIVE_BLOCK_REQUIRED_FOR_RECENT_WINDOW');
  const coverage = blockWindow(params, block.number, address === BORROWER && !recent ? INCIDENT_FROM_BLOCK : Math.max(0, block.number - 999));
  if (!rpcAvailable && address !== BORROWER && !params.has('fromBlock')) throw new ChainError('FROM_BLOCK_REQUIRED_WITHOUT_RPC', 400);
  // In explorer-only mode the range ceiling is an explicit query bound, not a chain tip.
  if (!rpcAvailable) block.number = coverage.toBlock;
  let windowComplete = true, internalETH: 'available' | 'unavailable' | 'partial' = 'available', provider = 'rpc';
  const nodes = new Map<string, TraceNode>([[address, { id: address, address, depth: 0, kind: 'unknown', label: address === BORROWER ? 'Reported Aave borrower' : undefined }]]);
  const edges = new Map<string, EvidenceEdge>();
  let frontier: Receipt[] = [{ address, block: coverage.fromBlock }];
  const visited = new Map<string, Receipt>(); let nativeMode: 'alchemy' | 'trace' | 'explorer' = config.alchemyUrl ? 'alchemy' : rpcAvailable ? 'trace' : 'explorer';
  for (let level = 0; level < depth && frontier.length; level++) {
    const next: Receipt[] = [];
    for (const current of frontier) {
      if (Date.now() > deadline) { windowComplete = false; warnings.push('TRACE_TIME_BUDGET_REACHED'); break; }
      if (visited.has(current.address) || terminalContracts.has(current.address)) continue;
      visited.set(current.address, current);
      let outgoing: EvidenceEdge[] = [];
      if (rpcAvailable) {
        try { outgoing.push(...await rpcTokenEdges(rpc, current.address, Math.max(coverage.fromBlock, current.block), coverage.toBlock)); }
        catch (error) { warnings.push(`WETH_${errorCode(error)}`); windowComplete = false; }
      }
      try {
        let native;
        if (nativeMode === 'alchemy') {
          try { native = await alchemyNative(config.alchemyUrl!, current.address, Math.max(coverage.fromBlock, current.block), coverage.toBlock, deadline); }
          catch { warnings.push('ALCHEMY_UNAVAILABLE_EXPLORER_FALLBACK'); nativeMode = 'explorer'; }
        }
        if (nativeMode === 'trace') {
          try { native = await traceFilterNative(rpc, current.address, Math.max(coverage.fromBlock, current.block), coverage.toBlock); }
          catch { warnings.push('TRACE_FILTER_UNAVAILABLE_EXPLORER_FALLBACK'); nativeMode = 'explorer'; }
        }
        if (nativeMode === 'explorer') native = await explorerNative(current.address, Math.max(coverage.fromBlock, current.block), coverage.toBlock, level === 0 && address === BORROWER, deadline);
        if (native) {
          outgoing.push(...native.edges); windowComplete &&= native.complete; warnings.push(...native.warnings);
          if (native.internalETH !== 'available') internalETH = native.internalETH;
        }
      } catch (error) { windowComplete = false; internalETH = 'unavailable'; warnings.push(errorCode(error)); }
      provider = nativeMode === 'explorer' ? (rpcAvailable ? 'rpc+blockscout' : 'blockscout') : nativeMode;
      outgoing = outgoing.sort((a, b) => a.blockNumber - b.blockNumber || (a.transactionIndex ?? 0) - (b.transactionIndex ?? 0) || (a.logIndex ?? 0) - (b.logIndex ?? 0));
      for (const edge of outgoing) {
        if (edge.blockNumber < coverage.fromBlock || edge.blockNumber > coverage.toBlock) continue;
        if (edge.from !== current.address && !(level === 0 && address === BORROWER && edge.from === GATEWAY && edge.to === address)) continue;
        if (edge.from === current.address && !followsReceipt(edge, current, level === 0)) {
          if (edge.blockNumber === current.block && (edge.transactionIndex === undefined || current.index === undefined)) { windowComplete = false; warnings.push('UNORDERED_SAME_BLOCK_EDGE_EXCLUDED'); }
          continue;
        }
        if (edges.size >= LIMITS.maxEdges) { windowComplete = false; warnings.push('GRAPH_EDGE_LIMIT_REACHED'); break; }
        edges.set(edge.id, edge);
        const other = edge.from === current.address ? edge.to : edge.from;
        if (!nodes.has(other)) {
          if (nodes.size >= LIMITS.maxNodes) { windowComplete = false; warnings.push('GRAPH_NODE_LIMIT_REACHED'); edges.delete(edge.id); continue; }
          nodes.set(other, { id: other, address: other, depth: level + 1, kind: terminalContracts.has(other) ? 'contract' : 'unknown', label: labels[other] });
        }
        if (edge.from === current.address && edge.kind !== 'unwrap' && !terminalContracts.has(other)) {
          const receipt = { address: other, block: edge.blockNumber, index: edge.transactionIndex };
          const expanded = visited.get(other);
          if (expanded) {
            const earlier = earliestReceipt(expanded, receipt);
            if (earlier.block < expanded.block || (earlier.block === expanded.block && earlier.index !== expanded.index)) {
              windowComplete = false; warnings.push('EARLIER_RECEIPT_DISCOVERED_AFTER_EXPANSION');
            }
          } else {
            const index = next.findIndex(x => x.address === other);
            if (index < 0) next.push(receipt); else next[index] = earliestReceipt(next[index], receipt);
          }
        }
      }
      if (edges.size >= LIMITS.maxEdges || nodes.size >= LIMITS.maxNodes) break;
    }
    frontier = next;
    if (Date.now() > deadline) { windowComplete = false; warnings.push('TRACE_TIME_BUDGET_REACHED'); break; }
  }
  const result = [...edges.values()];
  if (rpcAvailable) await enrichTimes(rpc, result, warnings);
  if (!rpcAvailable) windowComplete = false;
  if (!result.length && warnings.some(x => /UNAVAILABLE|UNREACHABLE/.test(x))) warnings.push('NO_RESULTS_IS_NOT_EVIDENCE_OF_NO_ACTIVITY');
  return { mode: warnings.length ? 'degraded' : 'live', address, chainId: 1, asOf: new Date().toISOString(), block, nodes: [...nodes.values()], edges: result,
    coverage: { ...coverage, complete: coverage.complete && windowComplete, windowComplete,
      nextFromBlock: windowComplete ? coverage.nextFromBlock : null, retryFromBlock: windowComplete ? null : coverage.fromBlock,
      internalETH, maxDepth: depth, provider }, warnings: [...new Set(warnings)],
    interpretation: {
      attribution: 'Edges are observed movements, not proof of common ownership. Values are transaction amounts, not uniquely attributable stolen proceeds.',
      commingling: 'The reported borrower received 3,552 ETH before its Aave borrow. Its 23,314.5 ETH outgoing transfer mixed sources. Subsequent outputs cannot be uniquely assigned to the borrowed ETH.',
      scope: 'Forward Ethereum WETH and native ETH transfers only. Swaps, token changes and bridges require additional evidence; this graph does not infer cross-chain continuity.',
      finality: 'Explorer-only results have no independent finality or canonical block-hash verification. Re-query overlapping block windows when polling.',
      limits: 'A window cursor continues the same seed and range. To follow a discovered address beyond the window, query that address from its receipt block. Repeated transfers are not summed as recovered funds.',
    },
  };
}
