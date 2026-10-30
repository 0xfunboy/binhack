import type { LiveEvent, WalletSnapshot } from '../live/types';
import { array, cursorDecode, cursorEncode, eventBase, holding, integer, isXrpAddress, measured, MonitorError, rawInteger, record, snapshot, timestamp, units, walletBase } from './common';
import { createPublicRpcPool, rpcErrorCode, rpcFailureWarnings } from './public-rpc';

const RPC = 'https://s2.ripple.com:51234/';
const pool = createPublicRpcPool([
  { id: 'xrpl-ripple-s2', url: RPC },
  { id: 'xrpl-ripple-s1', url: 'https://s1.ripple.com:51234/' },
  { id: 'xrpl-community', url: 'https://xrplcluster.com' },
], 350);
const RIPPLE_EPOCH = 946684800;
async function rpc(method: string, params: unknown, deadline: number) {
  return pool.read({ method, params: [params] }, raw => {
    const body = record(raw), result = record(body.result), error = result.error ?? body.error;
    if (error !== undefined || result.status !== 'success') throw new MonitorError(rpcErrorCode('XRPL', typeof error === 'object' ? record(error).code : error ?? result.error_code));
    return result;
  }, deadline);
}
function marker(value: unknown): { ledger: number; seq: number } | null {
  const row = record(value); return integer(row.ledger) !== null && integer(row.seq) !== null ? { ledger: Number(row.ledger), seq: Number(row.seq) } : null;
}

/** Use delivered_amount, not the requested Amount: XRPL partial payments can deliver less. */
export function decodeXrpTransaction(value: unknown, subject: string, source = RPC): LiveEvent[] {
  const row = record(value), tx = record(row.tx || row.tx_json), meta = record(row.meta);
  const hash = tx.hash || row.hash;
  if (row.validated !== true || meta.TransactionResult !== 'tesSUCCESS' || tx.TransactionType !== 'Payment' || typeof hash !== 'string' || !/^[a-fA-F0-9]{64}$/.test(hash)) return [];
  const from = tx.Account, to = tx.Destination;
  const raw = rawInteger(meta.delivered_amount ?? meta.DeliveredAmount);
  // Issued currencies are objects; they must not be interpreted as native XRP.
  // Cross-currency payment senders can spend an issued asset while the recipient gets XRP.
  if (tx.SendMax !== undefined || array(tx.Paths).length || rawInteger(tx.Amount ?? tx.DeliverMax) === null) return [];
  if (!isXrpAddress(from) || !isXrpAddress(to) || raw === null || raw === '0' || (from !== subject && to !== subject)) return [];
  const date = integer(tx.date);
  return [{ ...eventBase('xrp', hash.toUpperCase(), subject, source), id: `xrp:${hash.toUpperCase()}:payment`, from, to,
    asset: 'XRP', decimals: 6, rawAmount: raw, amount: units(raw, 6), timestamp: date === null ? null : timestamp(date + RIPPLE_EPOCH),
    blockNumber: integer(tx.ledger_index ?? row.ledger_index), logIndex: integer(meta.TransactionIndex),
    evidence: ['xrpl-validated-ledger-transaction', 'successful-payment-delivered-amount'],
    warnings: ['ADDRESS_CONTROL_NOT_INFERRED', 'TRANSFER_IS_NOT_A_SALE', 'XRPL_LEDGER_INDEX_IS_NOT_ETHEREUM_BLOCK_HEIGHT'] }];
}

export async function xrpWallet(address: string, cursor: string | null, label?: string): Promise<WalletSnapshot> {
  if (!isXrpAddress(address)) throw new MonitorError('INVALID_XRPL_ADDRESS', 400);
  const position = cursorDecode(cursor, 'xrp', address);
  if (position !== null && !marker(position)) throw new MonitorError('INVALID_XRPL_CURSOR', 400);
  const at = new Date().toISOString(), deadline = Date.now() + 20_000, wallet = walletBase('xrp', address, label);
  const [balance, history] = await Promise.all([
    measured('xrpl-validated-balance', ['xrpl-native-balance'], async () => {
      const read = await rpc('account_info', { account: address, ledger_index: 'validated' }, deadline), result = read.value, data = record(result.account_data);
      if (result.validated !== true || data.Account !== address || rawInteger(data.Balance) === null || integer(result.ledger_index) === null) throw new MonitorError('XRPL_ACCOUNT_MISMATCH');
      return { raw: rawInteger(data.Balance)!, ledger: Number(result.ledger_index), read };
    }),
    measured('xrpl-payments', ['xrpl-validated-recent-native-payments'], async () => {
      const read = await rpc('account_tx', { account: address, ledger_index_min: -1, ledger_index_max: -1, limit: 20, binary: false, forward: false, ...(position ? { marker: position } : {}) }, deadline), result = read.value;
      if (result.account !== address || result.validated !== true || !Array.isArray(result.transactions) || result.transactions.length > 20) throw new MonitorError('XRPL_HISTORY_INVALID');
      if (result.marker !== undefined && !marker(result.marker)) throw new MonitorError('XRPL_HISTORY_CURSOR_INVALID');
      return { result, read };
    }),
  ]);
  if (balance.value) wallet.holdings.push(holding('XRP', balance.value.raw, 6, at));
  const events = history.value ? array(history.value.result.transactions).flatMap(value => decodeXrpTransaction(value, address, history.value!.read.source)) : [];
  const next = !history.value ? cursorEncode('xrp', address, position) : history.value.result.marker ? cursorEncode('xrp', address, marker(history.value.result.marker)) : null;
  const warnings = ['ATTRIBUTION_SOURCE_REPORTED_OR_USER_REQUESTED', 'XRP_DIRECT_NATIVE_PAYMENTS_ONLY', 'XRPL_CROSS_CURRENCY_PAYMENTS_ISSUED_ASSETS_CHECKS_AND_OFFERS_NOT_INDEXED', 'CHECK_CREATION_IS_NOT_A_PAYMENT', 'LIMITED_RECENT_HISTORY_PAGE'];
  if (balance.value) { balance.provider.covers.push(`rpc:${balance.value.read.source}`); warnings.push(...rpcFailureWarnings('XRPL', balance.value.read.failures)); }
  if (history.value) { history.provider.covers.push(`rpc:${history.value.read.source}`); warnings.push(...rpcFailureWarnings('XRPL', history.value.read.failures)); }
  return snapshot(wallet, events, [balance.provider, history.provider], warnings,
    { next, complete: !!history.value && next === null, fromBlock: null, toBlock: balance.value?.ledger ?? null }, at);
}
