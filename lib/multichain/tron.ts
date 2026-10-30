import type { LiveEvent, WalletSnapshot } from '../live/types';
import { array, cursorDecode, cursorEncode, eventBase, fetchJson, holding, integer, measured, MonitorError, rawInteger, record, snapshot, timestamp, tronBase58, tronHex, units, walletBase } from './common';
import { multichainConfig } from './config';

const API = 'https://api.trongrid.io';
export const TRON_TOKENS: Record<string, { symbol: string; decimals: number; source: string }> = {
  TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: { symbol: 'USDT', decimals: 6, source: 'https://tether.to/en/supported-protocols/' },
  TXJgMdjVX5dKiQaUi9QobwNxtSQaFqccvd: { symbol: 'jUSDT', decimals: 8, source: 'https://docs.justlend.org/developers/deployed_contracts/' },
};
const TRANSFER = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
let nextRequest = 0;
async function tronRead(path: string, body: unknown, deadline: number) {
  const wait = Math.max(0, nextRequest - Date.now());
  if (Date.now() + wait >= deadline) throw new MonitorError('TRON_TIME_BUDGET_EXCEEDED');
  nextRequest = Date.now() + wait + 500;
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  const key = multichainConfig().tronGridApiKey;
  return fetchJson(API + path, body, deadline, key ? { 'TRON-PRO-API-KEY': key } : {});
}

export async function decodeTronNative(value: unknown, subject: string): Promise<LiveEvent[]> {
  const row = record(value), hash = row.txID, block = integer(row.blockNumber);
  if (typeof hash !== 'string' || !/^[\da-fA-F]{64}$/.test(hash) || block === null || !array(row.ret).length || array(row.ret).some(ret => record(ret).contractRet !== 'SUCCESS')) return [];
  const events: LiveEvent[] = [];
  for (const [index, raw] of array(record(row.raw_data).contract).entries()) {
    const contract = record(raw), parameter = record(record(contract.parameter).value);
    // TRC-10 TransferAssetContract can use a copied stablecoin name and is never native TRX.
    if (contract.type !== 'TransferContract') continue;
    const from = await tronBase58(parameter.owner_address), to = await tronBase58(parameter.to_address), amount = rawInteger(parameter.amount);
    if (!from || !to || amount === null || amount === '0' || (from !== subject && to !== subject)) continue;
    events.push({ ...eventBase('tron', hash.toLowerCase(), subject, API), id: `tron:${hash.toLowerCase()}:native:${index}`, from, to,
      asset: 'TRX', decimals: 6, rawAmount: amount, amount: units(amount, 6), blockNumber: block, timestamp: timestamp(row.block_timestamp, 1), logIndex: index,
      evidence: ['trongrid-confirmed-transaction', 'successful-native-transfer-contract'] });
  }
  return events;
}

export async function decodeTronReceipt(value: unknown, hash: string, subject: string): Promise<LiveEvent[]> {
  const row = record(value);
  if (row.id !== hash || integer(row.blockNumber) === null || record(row.receipt).result !== 'SUCCESS' || !Array.isArray(row.log)) return [];
  const events: LiveEvent[] = [];
  for (const [index, raw] of row.log.entries()) {
    const log = record(raw), topics = array(log.topics);
    if (topics.length !== 3 || String(topics[0]).toLowerCase() !== TRANSFER || !topics.slice(1).every(t => typeof t === 'string' && /^0{24}[\da-fA-F]{40}$/.test(t)) || typeof log.data !== 'string' || !/^[\da-fA-F]{64}$/.test(log.data)) continue;
    const emitter = typeof log.address === 'string' && /^[\da-fA-F]{40}$/.test(log.address) ? await tronBase58('41' + log.address) : null;
    const identity = emitter ? TRON_TOKENS[emitter] : null;
    if (!identity) continue;
    const from = await tronBase58('41' + String(topics[1]).slice(-40)), to = await tronBase58('41' + String(topics[2]).slice(-40));
    const amount = BigInt('0x' + log.data).toString();
    if (!from || !to || amount === '0' || (from !== subject && to !== subject)) continue;
    events.push({ ...eventBase('tron', hash, subject, API), id: `tron:${hash}:log:${index}`, from, to, asset: identity.symbol,
      tokenAddress: emitter, decimals: identity.decimals, rawAmount: amount, amount: units(amount, identity.decimals), blockNumber: Number(row.blockNumber),
      timestamp: timestamp(row.blockTimeStamp, 1), logIndex: index, evidence: ['tron-solidity-confirmed-receipt', 'canonical-token-log-emitter', 'receipt-log-index'] });
  }
  return events;
}

const receiptCache = new Map<string, { value: unknown; time: number }>();
async function receipt(hash: string, deadline: number): Promise<unknown> {
  const cached = receiptCache.get(hash); if (cached && Date.now() - cached.time < 600_000) return cached.value;
  const value = await tronRead('/walletsolidity/gettransactioninfobyid', { value: hash }, deadline);
  if (record(value).id !== hash || integer(record(value).blockNumber) === null || !Array.isArray(record(value).log)) throw new MonitorError('TRON_RECEIPT_INVALID');
  receiptCache.set(hash, { value, time: Date.now() }); if (receiptCache.size > 150) receiptCache.delete(receiptCache.keys().next().value!);
  return value;
}

type Position = { native: string | null; token: string | null };
function position(value: unknown): Position {
  const row = record(value), valid = (v: unknown) => v === null || typeof v === 'string' && /^[a-zA-Z0-9_-]{1,700}$/.test(v);
  if (!valid(row.native) || !valid(row.token)) throw new MonitorError('INVALID_TRON_CURSOR', 400);
  return { native: row.native as string | null, token: row.token as string | null };
}

export async function tronWallet(address: string, cursor: string | null, label?: string): Promise<WalletSnapshot> {
  const accountHex = await tronHex(address), decoded = cursorDecode(cursor, 'tron', address), page = decoded === null ? null : position(decoded);
  const at = new Date().toISOString(), deadline = Date.now() + 23_000, wallet = walletBase('tron', address, label);
  const pageRead = async (type: 'transactions' | 'transactions/trc20', fingerprint: string | null | undefined) => {
    const query = new URLSearchParams({ limit: '20', only_confirmed: 'true', order_by: 'block_timestamp,desc' });
    if (fingerprint) query.set('fingerprint', fingerprint);
    const result = record(await tronRead(`/v1/accounts/${address}/${type}?${query}`, undefined, deadline));
    if (result.success !== true || !Array.isArray(result.data) || result.data.length > 20) throw new MonitorError('TRON_HISTORY_INVALID');
    const next = record(result.meta).fingerprint;
    if (next !== undefined && (typeof next !== 'string' || !/^[a-zA-Z0-9_-]{1,700}$/.test(next))) throw new MonitorError('TRON_HISTORY_CURSOR_INVALID');
    return { rows: result.data, next: typeof next === 'string' ? next : null };
  };
  const [balance, native, token] = await Promise.all([
    measured('tron-account', ['tron-native-and-known-trc20-balances'], async () => {
      const result = record(await tronRead(`/v1/accounts/${address}`, undefined, deadline));
      const row = record(array(result.data)[0]);
      if (result.success !== true || row.address !== accountHex || !Array.isArray(row.trc20) || rawInteger(row.balance ?? 0) === null) throw new MonitorError('TRON_ACCOUNT_MISMATCH');
      return row;
    }),
    page?.native === null ? Promise.resolve(null) : measured('tron-native-transfers', ['tron-confirmed-native-history'], () => pageRead('transactions', page?.native)),
    page?.token === null ? Promise.resolve(null) : measured('tron-token-receipts', ['tron-known-trc20-receipt-history'], () => pageRead('transactions/trc20', page?.token)),
  ]);
  const providers = [balance.provider, ...(native ? [native.provider] : []), ...(token ? [token.provider] : [])];
  const warnings = ['ATTRIBUTION_SOURCE_REPORTED_OR_USER_REQUESTED', 'TRON_TRC10_AND_INTERNAL_NATIVE_CALLS_NOT_INDEXED', 'UNRECOGNIZED_TRC20_CONTRACTS_EXCLUDED', 'JUSDT_IS_A_DEPOSIT_TOKEN_NOT_ONE_USDT_PER_TOKEN', 'LIMITED_RECENT_HISTORY_PAGE'];
  if (balance.value) {
    wallet.holdings.push(holding('TRX', rawInteger(balance.value.balance ?? 0)!, 6, at));
    const tokens = Object.assign({}, ...array(balance.value.trc20).map(record)) as Record<string, unknown>;
    for (const [contract, identity] of Object.entries(TRON_TOKENS)) {
      const raw = rawInteger(tokens[contract] ?? '0');
      if (raw !== null) wallet.holdings.push(holding(identity.symbol, raw, identity.decimals, at, contract));
    }
  }
  const events: LiveEvent[] = [];
  for (const row of native?.value?.rows || []) events.push(...await decodeTronNative(row, address));
  let receiptFailed = false;
  const hashes = [...new Set<string>((token?.value?.rows || []).map(record).filter(row => TRON_TOKENS[String(record(row.token_info).address)] && typeof row.transaction_id === 'string' && /^[\da-fA-F]{64}$/.test(row.transaction_id)).map(row => String(row.transaction_id).toLowerCase()))];
  // Confirm the actual token emitter and log index; source token names do not establish identity.
  for (const hash of hashes) {
    try { events.push(...await decodeTronReceipt(await receipt(hash, deadline), hash, address)); }
    catch { receiptFailed = true; }
  }
  if (receiptFailed && token) { token.provider.state = 'partial'; warnings.push('TRON_RECEIPT_COVERAGE_PARTIAL_RETRY_PAGE'); }
  let next: string | null = null;
  const nativeNext = native?.value?.next ?? null, tokenNext = token?.value?.next ?? null;
  const failed = (native && !native.value) || (token && !token.value) || receiptFailed;
  if (failed) { next = cursorEncode('tron', address, page); warnings.push('TRON_RETRY_CURRENT_PAGE'); }
  else if (nativeNext || tokenNext) next = cursorEncode('tron', address, { native: nativeNext, token: tokenNext });
  return snapshot(wallet, events, providers, warnings, { next, complete: !failed && next === null, fromBlock: null, toBlock: null }, at);
}
