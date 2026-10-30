import { LIMITS, PUBLIC_RPC, providerConfig } from './config';
import { hex } from './codec';
import type { BlockRef, RpcBlock, RpcLog } from './types';

export class ChainError extends Error {
  constructor(public code: string, public status = 503, public retryAfterMs = 0) { super(code); this.name = 'ChainError'; }
}
export type RpcTransport = (<T>(method: string, params: unknown[]) => Promise<T>) & { pin?: (block: BlockRef) => void };

export function retryDelay(value: string | null, now = Date.now()) {
  if (!value) return 350;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(100, Math.min(1000, delay)) : 350;
}
const transient = (error: unknown) => error instanceof ChainError && ['RPC_RATE_LIMITED', 'RPC_HTTP_502', 'RPC_HTTP_503', 'RPC_HTTP_504', 'RPC_UNREACHABLE'].includes(error.code);
export async function boundedDelay(ms: number, deadline: number) {
  if (Date.now() + ms >= deadline) throw new ChainError('PROVIDER_TIME_BUDGET_EXCEEDED');
  await new Promise(resolve => setTimeout(resolve, ms));
}

export function createRpc(url?: string, options: { deadline?: number } = {}): RpcTransport {
  const config = providerConfig();
  const initialUrl = url || config.rpcUrl;
  const allowPublicFallback = url === undefined && !config.configured;
  const parsed = new URL(initialUrl);
  if (!['https:', 'http:'].includes(parsed.protocol)) throw new ChainError('INVALID_SERVER_RPC_CONFIGURATION');
  const deadline = options.deadline ?? Date.now() + 22_000;
  let count = 0, activeUrl = initialUrl;
  let checkpoint: BlockRef | undefined;
  let failover: Promise<void> | undefined;
  const raw = async <T>(endpoint: string, method: string, params: unknown[]): Promise<T> => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new ChainError('PROVIDER_TIME_BUDGET_EXCEEDED');
    if (++count > LIMITS.requestBudget) throw new ChainError('REQUEST_BUDGET_EXCEEDED');
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'funboy-onchain-analysis/1.0' },
        body: JSON.stringify({ jsonrpc: '2.0', id: count, method, params }), signal: AbortSignal.timeout(Math.min(LIMITS.timeout, remaining)) });
      if (!response.ok) { await response.body?.cancel(); throw new ChainError(response.status === 429 ? 'RPC_RATE_LIMITED' : `RPC_HTTP_${response.status}`, 503, retryDelay(response.headers.get('retry-after'))); }
      const data = await response.json() as { result?: T; error?: { code: number; message: string } };
      if (data.error) {
        // Never expose raw provider text; some providers echo credential-bearing URLs.
        const message = String(data.error.message || '').toLowerCase();
        if (/rate.?limit|too many requests|requests per|compute units|quota|throttl|\b429\b/.test(message)) throw new ChainError('RPC_RATE_LIMITED', 503, 350);
        if (/block range|too many (results|logs)|query returned more|response (size|too large)|log limit|range.*(large|limit|exceed)|exceed.*(block|result)/.test(message)) throw new ChainError('RPC_QUERY_LIMIT');
        if (data.error.code === -32005) throw new ChainError('RPC_RATE_LIMITED', 503, 350);
        if (method === 'eth_getBlockByNumber' && params[0] === 'finalized' && (data.error.code === -32602 || /finalized.*(unsupported|invalid|not supported|not available)/.test(message))) throw new ChainError('RPC_BLOCK_TAG_UNSUPPORTED');
        if (data.error.code === -32601 || /not supported|not available|method not found|does not exist/.test(message)) throw new ChainError('RPC_METHOD_UNAVAILABLE');
        throw new ChainError('RPC_CALL_FAILED');
      }
      if (data.result === undefined || data.result === null) throw new ChainError('RPC_EMPTY_RESULT');
      return data.result;
    } catch (error) { if (error instanceof ChainError) throw error; throw new ChainError('RPC_UNREACHABLE'); }
  };
  const switchToPublicFallback = async () => {
    if (!failover) failover = (async () => {
      const secondary = PUBLIC_RPC[1];
      const chain = await raw<string>(secondary, 'eth_chainId', []);
      if (Number(BigInt(chain)) !== 1) throw new ChainError('WRONG_CHAIN', 502);
      if (checkpoint?.hash) {
        const peer = await raw<RpcBlock>(secondary, 'eth_getBlockByNumber', [hex(checkpoint.number), false]);
        if (peer.hash !== checkpoint.hash) throw new ChainError('RPC_FAILOVER_BLOCK_MISMATCH', 502);
      }
      activeUrl = secondary;
    })();
    await failover;
  };
  const rpc: RpcTransport = async <T>(method: string, params: unknown[]): Promise<T> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return await raw<T>(activeUrl, method, params); }
      catch (error) {
        const traceMethodFallback = allowPublicFallback && activeUrl === PUBLIC_RPC[0] && ['trace_filter', 'trace_transaction'].includes(method) && error instanceof ChainError && error.code === 'RPC_METHOD_UNAVAILABLE';
        if (attempt === 1 || (!transient(error) && !traceMethodFallback)) throw error;
        if (!traceMethodFallback) await boundedDelay(error instanceof ChainError ? error.retryAfterMs || 350 : 350, deadline);
        if (allowPublicFallback && activeUrl === PUBLIC_RPC[0]) await switchToPublicFallback();
      }
    }
    throw new ChainError('RPC_CALL_FAILED');
  };
  rpc.pin = (block: BlockRef) => { checkpoint = block; };
  return rpc;
}

export async function pinnedBlock(rpc: RpcTransport): Promise<BlockRef> {
  const chain = await rpc<string>('eth_chainId', []);
  if (Number(BigInt(chain)) !== 1) throw new ChainError('WRONG_CHAIN', 502);
  let block: RpcBlock, finality: BlockRef['finality'] = 'finalized';
  try { block = await rpc<RpcBlock>('eth_getBlockByNumber', ['finalized', false]); }
  catch (error) {
    if (!(error instanceof ChainError) || error.code !== 'RPC_BLOCK_TAG_UNSUPPORTED') throw error;
    const head = Number(BigInt(await rpc<string>('eth_blockNumber', [])));
    block = await rpc<RpcBlock>('eth_getBlockByNumber', [hex(Math.max(0, head - 12)), false]);
    finality = 'confirmations-12';
  }
  const pinned: BlockRef = { number: Number(BigInt(block.number)), hash: block.hash, timestamp: new Date(Number(BigInt(block.timestamp)) * 1000).toISOString(), finality };
  rpc.pin?.(pinned);
  return pinned;
}

export async function logsFor(rpc: RpcTransport, filter: { address: string | string[]; topics: (string | string[] | null)[] }, fromBlock: number, toBlock: number): Promise<RpcLog[]> {
  if (toBlock < fromBlock) return [];
  // Adaptive splitting handles common public RPC range limits without skipping blocks.
  try { return await rpc<RpcLog[]>('eth_getLogs', [{ ...filter, fromBlock: hex(fromBlock), toBlock: hex(toBlock) }]); }
  catch (error) {
    if (error instanceof ChainError && error.code === 'RPC_QUERY_LIMIT' && toBlock > fromBlock) {
      const middle = Math.floor((fromBlock + toBlock) / 2);
      const a = await logsFor(rpc, filter, fromBlock, middle);
      const b = await logsFor(rpc, filter, middle + 1, toBlock);
      return [...a, ...b];
    }
    throw error;
  }
}

export function parseBlock(value: string | null, defaultValue: number): number {
  if (!value || value === 'latest' || value === 'finalized') return defaultValue;
  if (!/^(0x[0-9a-fA-F]+|[0-9]+)$/.test(value)) throw new ChainError('INVALID_BLOCK', 400);
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > 100_000_000) throw new ChainError('INVALID_BLOCK', 400);
  return n;
}

export function blockWindow(params: URLSearchParams, head: number, defaultFrom = Math.max(0, head - 999)) {
  const fromBlock = parseBlock(params.get('fromBlock'), defaultFrom);
  const requestedToBlock = Math.min(head, parseBlock(params.get('toBlock'), head));
  if (fromBlock > requestedToBlock) throw new ChainError('INVALID_BLOCK_RANGE', 400);
  const toBlock = Math.min(requestedToBlock, fromBlock + LIMITS.blockWindow - 1);
  return { fromBlock, toBlock, requestedToBlock, complete: toBlock === requestedToBlock, nextFromBlock: toBlock < requestedToBlock ? toBlock + 1 : null };
}

export async function enrichTimes<T extends { blockNumber: number; timestamp: string | null }>(rpc: RpcTransport, entries: T[], warnings: string[]) {
  const blocks = [...new Set(entries.filter(x => !x.timestamp).map(x => x.blockNumber))];
  const known = new Map<number, string>();
  for (let start = 0; start < Math.min(blocks.length, 16); start += 2) {
    const batch = blocks.slice(start, start + 2);
    const result = await Promise.allSettled(batch.map(n => rpc<RpcBlock>('eth_getBlockByNumber', [hex(n), false])));
    result.forEach((r, i) => { if (r.status === 'fulfilled') known.set(batch[i], new Date(Number(BigInt(r.value.timestamp)) * 1000).toISOString()); });
  }
  for (const entry of entries) entry.timestamp ||= known.get(entry.blockNumber) || null;
  if (entries.some(e => !e.timestamp)) warnings.push('SOME_BLOCK_TIMESTAMPS_UNAVAILABLE');
}

export function errorCode(error: unknown) { return error instanceof ChainError ? error.code : 'PROVIDER_RESPONSE_INVALID'; }
