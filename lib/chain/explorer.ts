import { GATEWAY, LIMITS } from './config';
import { decimal, isAddress, isHash } from './codec';
import { boundedDelay, ChainError, errorCode, retryDelay } from './rpc';
import type { EvidenceEdge } from './types';

export interface ExplorerTransaction { [key: string]: string }
interface ExplorerPage { result: ExplorerTransaction[] | string; status: string; message: string }
async function readExplorerPage(url: string, deadline: number): Promise<ExplorerPage> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new ChainError('PROVIDER_TIME_BUDGET_EXCEEDED');
      const response = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'funboy-onchain-analysis/1.0' }, signal: AbortSignal.timeout(Math.min(LIMITS.timeout, remaining)) });
      if (!response.ok) throw new ChainError(response.status === 429 ? 'EXPLORER_RATE_LIMITED' : `EXPLORER_HTTP_${response.status}`, 503, retryDelay(response.headers.get('retry-after')));
      const body = await response.json() as ExplorerPage;
      if (!Array.isArray(body.result) && /rate.?limit|too many requests|quota|throttl/i.test(`${body.message} ${typeof body.result === 'string' ? body.result : ''}`)) throw new ChainError('EXPLORER_RATE_LIMITED', 503, 350);
      return body;
    } catch (cause) {
      const error = cause instanceof ChainError ? cause : new ChainError('EXPLORER_UNREACHABLE');
      if (attempt === 1 || !['EXPLORER_RATE_LIMITED', 'EXPLORER_HTTP_502', 'EXPLORER_HTTP_503', 'EXPLORER_HTTP_504', 'EXPLORER_UNREACHABLE'].includes(error.code)) throw error;
      await boundedDelay(error.retryAfterMs || 350, deadline);
    }
  }
  throw new ChainError('EXPLORER_UNAVAILABLE');
}
export async function explorerTransactions(address: string, action: 'txlist' | 'txlistinternal', fromBlock: number, toBlock: number, deadline = Date.now() + 22_000) {
  const rows: ExplorerTransaction[] = []; let complete = true; const warnings: string[] = [];
  for (let page = 1; page <= LIMITS.explorerPages; page++) {
    const query = new URLSearchParams({ module: 'account', action, address, startblock: String(fromBlock), endblock: String(toBlock), sort: 'asc', page: String(page), offset: String(LIMITS.pageSize) });
    const body = await readExplorerPage(`https://eth.blockscout.com/api?${query}`, deadline);
    if (!Array.isArray(body.result)) {
      if (/no transactions found/i.test(body.message || '')) break;
      throw new ChainError('EXPLORER_RESPONSE_INVALID');
    }
    if (body.status === '2' || /not yet|not been|not.*processed|partial/i.test(body.message || '')) { complete = false; warnings.push('EXPLORER_INDEXING_PARTIAL'); }
    rows.push(...body.result);
    if (body.result.length < LIMITS.pageSize) break;
    if (page === LIMITS.explorerPages) { complete = false; warnings.push('EXPLORER_PAGE_LIMIT_REACHED'); }
  }
  return { rows, complete, warnings };
}

export function decodeExplorerTransaction(row: ExplorerTransaction, internal: boolean): EvidenceEdge | null {
  const from = row.from?.toLowerCase(), to = (row.to || row.contractAddress)?.toLowerCase(), hash = row.hash || row.transactionHash;
  if (!isAddress(from) || !isAddress(to) || !isHash(hash) || row.isError === '1' || row.errCode || row.txreceipt_status === '0') return null;
  if (!/^\d+$/.test(row.value || '') || BigInt(row.value) <= BigInt(0)) return null;
  const block = Number(row.blockNumber), timestamp = Number(row.timeStamp);
  if (!Number.isSafeInteger(block) || !Number.isFinite(timestamp)) return null;
  const traceIdentifier = /^\d+(?:[_.,-]\d+)*$/.test(row.traceId || '') ? row.traceId : /^\d+$/.test(row.index || '') ? row.index : null;
  if (internal && !traceIdentifier) return null;
  return { id: `${hash}:${internal ? `internal-${traceIdentifier}` : 'external'}`, from, to,
    asset: 'ETH', amount: decimal(row.value), rawAmount: row.value, txHash: hash, blockNumber: block,
    blockHash: isHash(row.blockHash) ? row.blockHash : null,
    transactionIndex: /^\d+$/.test(row.transactionIndex || '') ? Number(row.transactionIndex) : undefined,
    timestamp: new Date(timestamp * 1000).toISOString(), kind: 'native-transfer',
    evidence: internal ? 'blockscout-internal' : 'blockscout-transaction', attribution: 'observed-transfer' };
}

export async function explorerNative(address: string, fromBlock: number, toBlock: number, includeBorrowReceipts = false, deadline = Date.now() + 22_000) {
  const results = await Promise.allSettled([
    explorerTransactions(address, 'txlist', fromBlock, toBlock, deadline),
    explorerTransactions(address, 'txlistinternal', fromBlock, toBlock, deadline),
  ]);
  const edges: EvidenceEdge[] = [], warnings: string[] = []; let complete = true, internalETH: 'available' | 'unavailable' | 'partial' = 'unavailable';
  let sourcesAvailable = 0;
  results.forEach((result, index) => {
    if (result.status !== 'fulfilled') { complete = false; warnings.push(index ? 'INTERNAL_ETH_UNAVAILABLE' : 'EXTERNAL_ETH_UNAVAILABLE', errorCode(result.reason)); return; }
    sourcesAvailable++;
    complete &&= result.value.complete; warnings.push(...result.value.warnings);
    if (index) internalETH = result.value.complete ? 'available' : 'partial';
    for (const row of result.value.rows) {
      const edge = decodeExplorerTransaction(row, Boolean(index));
      if (!edge && row.isError !== '1' && !row.errCode && row.txreceipt_status !== '0' && /^\d+$/.test(row.value || '') && BigInt(row.value) > BigInt(0)) { complete = false; warnings.push('MALFORMED_EXPLORER_VALUE_ROW_SKIPPED'); }
      if (edge && (edge.blockNumber < fromBlock || edge.blockNumber > toBlock || (edge.from !== address && edge.to !== address))) { complete = false; warnings.push('EXPLORER_QUERY_FILTER_MISMATCH'); }
      if (edge && edge.blockNumber >= fromBlock && edge.blockNumber <= toBlock && (edge.from === address || (includeBorrowReceipts && edge.to === address && edge.from === GATEWAY))) edges.push(edge);
    }
  });
  if (!sourcesAvailable) throw new ChainError(warnings.find(w => /^EXPLORER_(RATE|HTTP|UNREACHABLE)|^PROVIDER_TIME_BUDGET/.test(w)) || 'EXPLORER_UNAVAILABLE');
  return { edges, complete, internalETH, warnings };
}
