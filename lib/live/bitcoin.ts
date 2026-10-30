import seed from './bitcoin-seed.json';
import { decimal } from '../chain/codec';
import { ChainError } from '../chain/rpc';
import { amount, fetchJson, integer, isBtcAddress, isBtcHash, list, measured, nonnegative, record, unique } from './utils';
import type { BitcoinPanel, LiveEvent, LiveWallet, TransactionSnapshot, WalletSnapshot } from './types';

const ESPLORA = 'https://mempool.space/api';
const REFERENCE = 'https://binance-hack-watch.vercel.app/api/btc';
export function decodeBitcoinTransaction(raw: unknown, subject?: string): LiveEvent[] {
  const tx = record(raw), status = record(tx.status);
  if (!isBtcHash(tx.txid)) return [];
  const txHash = tx.txid;
  const inputs = unique(list(tx.vin).map(v => record(record(v).prevout).scriptpubkey_address).filter(isBtcAddress));
  const spendsSubject = subject ? inputs.includes(subject) : true;
  const soleFrom = inputs.length === 1 ? inputs[0] : null;
  const time = integer(status.block_time);
  return list(tx.vout).flatMap((value, index) => {
    const output = record(value), to = output.scriptpubkey_address, satoshis = integer(output.value);
    if (!isBtcAddress(to) || satoshis === null || satoshis === 0 || (subject && !spendsSubject && to !== subject)) return [];
    const rawAmount = String(satoshis);
    return [{ id: `bitcoin:${txHash}:output:${index}`, chain: 'bitcoin', txHash, blockNumber: integer(status.block_height), blockHash: isBtcHash(status.block_hash) ? status.block_hash : null,
      timestamp: time === null ? null : new Date(time * 1000).toISOString(), logIndex: index, from: soleFrom, to, wallet: subject || soleFrom,
      asset: 'BTC', tokenAddress: null, decimals: 8, amount: decimal(rawAmount, 8), rawAmount, usd: null, classification: 'transfer',
      sourceClassification: null, verification: 'verified', evidence: ['esplora-transaction-output'], source: ESPLORA,
      explorerUrl: `https://mempool.space/tx/${tx.txid}`, confirmations: status.confirmed === true ? 1 : 0,
      warnings: [...(soleFrom ? [] : ['MULTIPLE_INPUTS_NO_PRECISE_ADDRESS_TO_OUTPUT_ALLOCATION']), ...(status.confirmed === true ? ['CONFIRMED_AT_LEAST_ONCE_EXACT_DEPTH_NOT_QUERIED'] : ['UNCONFIRMED_BITCOIN_TRANSACTION']), 'ADDRESS_OWNERSHIP_NOT_INFERRED'] }];
  });
}
export async function bitcoinWallet(address: string, cursor: string | null): Promise<WalletSnapshot> {
  if (!isBtcAddress(address) || cursor && !isBtcHash(cursor)) throw new ChainError('INVALID_BITCOIN_ADDRESS_OR_CURSOR', 400);
  const fetchedAt = new Date().toISOString();
  const result = await measured('mempool.space', ['bitcoin-address-balance', 'bitcoin-utxo-transactions'], async () => {
    const [summary, transactions] = await Promise.all([
      fetchJson(`${ESPLORA}/address/${address}`),
      fetchJson(`${ESPLORA}/address/${address}/txs${cursor ? `/chain/${cursor}` : ''}`),
    ]);
    if (!Array.isArray(transactions) || typeof summary !== 'object' || summary === null) throw new ChainError('BITCOIN_RESPONSE_INVALID');
    return { summary: record(summary), transactions };
  });
  const wallet: LiveWallet = { address, chain: 'bitcoin', label: address.slice(0, 14), attribution: 'user-requested', holdings: [], totalUsd: null, verification: 'unverified', observedAt: null, explorerUrl: `https://mempool.space/address/${address}` };
  if (!result.value) return { mode: 'degraded', chain: 'bitcoin', address, fetchedAt, observedAt: null, block: null, wallet, events: [], frontier: [], providers: [result.provider], warnings: ['BITCOIN_PROVIDER_UNAVAILABLE'], cursor: { next: null, complete: false, fromBlock: null, toBlock: null } };
  const { summary, transactions } = result.value;
  if (summary.address !== address) throw new ChainError('BITCOIN_ADDRESS_RESPONSE_MISMATCH');
  const chain = record(summary.chain_stats), mempool = record(summary.mempool_stats);
  const funded = integer(chain.funded_txo_sum), spent = integer(chain.spent_txo_sum), pendingIn = integer(mempool.funded_txo_sum), pendingOut = integer(mempool.spent_txo_sum);
  if (funded !== null && spent !== null && funded >= spent) wallet.holdings.push({ asset: 'BTC', tokenAddress: null, amount: decimal(BigInt(funded) - BigInt(spent), 8), rawAmount: (BigInt(funded) - BigInt(spent)).toString(), decimals: 8, usd: null, priceUsd: null, priceOrigin: null, verification: 'verified', observedAt: fetchedAt });
  wallet.verification = wallet.holdings.length ? 'verified' : 'unverified'; wallet.observedAt = fetchedAt;
  const events = transactions.flatMap(tx => decodeBitcoinTransaction(tx, address));
  const confirmed = transactions.filter(tx => record(record(tx).status).confirmed === true);
  const tail = record(confirmed.at(-1));
  const next = confirmed.length >= 25 && isBtcHash(tail.txid) ? tail.txid : null;
  const warnings = ['UTXO_OUTPUTS_DO_NOT_PROVE_SHARED_OWNERSHIP', 'NO_UNIQUE_STOLEN_COIN_ATTRIBUTION'];
  if ((pendingIn || 0) + (pendingOut || 0) > 0) warnings.push('BALANCE_EXCLUDES_MEMPOOL_CHANGE');
  return { mode: 'live', chain: 'bitcoin', address, fetchedAt, observedAt: fetchedAt, block: null, wallet, events,
    frontier: events.filter(e => e.to && e.to !== address && e.from === address).map(e => ({ address: e.to!, chain: 'bitcoin', txHash: e.txHash, asset: 'BTC', amount: e.amount, verification: e.verification })),
    providers: [result.provider], warnings, cursor: { next, complete: next === null, fromBlock: null, toBlock: null } };
}
export async function bitcoinTransaction(hash: string): Promise<TransactionSnapshot> {
  if (!isBtcHash(hash)) throw new ChainError('INVALID_BITCOIN_HASH', 400);
  const result = await measured('mempool.space', ['bitcoin-transaction-output-proof'], () => fetchJson(`${ESPLORA}/tx/${hash}`));
  const events = result.value ? decodeBitcoinTransaction(result.value) : [];
  if (result.value && record(result.value).txid !== hash) throw new ChainError('BITCOIN_TRANSACTION_RESPONSE_MISMATCH');
  return { mode: result.value ? 'live' : 'degraded', chain: 'bitcoin', txHash: hash, fetchedAt: new Date().toISOString(), observedAt: events[0]?.timestamp || null,
    events, rejectedEvents: [], providers: [result.provider], warnings: ['MULTIPLE_INPUT_OUTPUT_ALLOCATION_IS_NOT_PROVEN', 'NO_UNIQUE_STOLEN_COIN_ATTRIBUTION'], verification: result.value ? 'verified' : 'unverified', explorerUrl: `https://mempool.space/tx/${hash}` };
}
export function normalizeBitcoinReference(raw: unknown, live: boolean): BitcoinPanel {
  const data = record(raw); const fetchedAt = new Date().toISOString(), prices = nonnegative(data.price);
  const wallets: LiveWallet[] = Object.entries(record(data.nodes)).slice(0, 150).flatMap(([address, value]) => {
    const row = record(value), quantity = amount(row.bal); if (!isBtcAddress(address) || quantity === null) return [];
    return [{ address, chain: 'bitcoin', label: `BTC ${address.slice(0, 12)}`, attribution: 'source-reported',
      holdings: [{ asset: 'BTC', tokenAddress: null, amount: quantity, rawAmount: null, decimals: 8, usd: prices === null ? null : Number(quantity) * prices, priceUsd: prices, priceOrigin: REFERENCE, verification: 'source-reported', observedAt: null }],
      totalUsd: prices === null ? null : Number(quantity) * prices, verification: 'source-reported', observedAt: null, explorerUrl: `https://mempool.space/address/${address}` }];
  });
  const events: LiveEvent[] = list(data.edges).slice(0, 500).flatMap((value, index) => {
    const row = record(value); if (!isBtcAddress(row.src) || !isBtcAddress(row.dst) || !isBtcHash(row.tx) || amount(row.btc) === null) return [];
    const time = integer(row.ts);
    return [{ id: `bitcoin-reference:${row.tx}:${index}`, chain: 'bitcoin', txHash: row.tx, blockNumber: null, blockHash: null, timestamp: time === null ? null : new Date(time * 1000).toISOString(),
      logIndex: null, from: row.src, to: row.dst, wallet: row.src, asset: 'BTC', tokenAddress: null, decimals: 8, amount: amount(row.btc)!, rawAmount: null,
      usd: prices === null ? null : Number(row.btc) * prices, classification: 'unknown', sourceClassification: 'reference-route', verification: 'source-reported', evidence: ['reference-feed'], source: REFERENCE,
      explorerUrl: `https://mempool.space/tx/${row.tx}`, confirmations: null, warnings: ['REFERENCE_UTXO_ALLOCATION_UNVERIFIED'] }];
  });
  if (!isBtcAddress(data.root) || wallets.length === 0 || nonnegative(data.stolen) === null) throw new ChainError('BITCOIN_REFERENCE_SCHEMA_INVALID');
  const updated = integer(data.updated); const observedAt = updated !== null && updated > 1_500_000_000 && updated * 1000 <= Date.now() + 60_000 ? new Date(updated * 1000).toISOString() : null;
  return { mode: live ? 'degraded' : 'snapshot', root: isBtcAddress(data.root) ? data.root : null, victim: isBtcAddress(data.victim) ? data.victim : null,
    reportedInitialBtc: nonnegative(data.stolen), reportedHeldBtc: wallets.length ? wallets.reduce((n, w) => n + Number(w.holdings[0]?.amount || 0), 0) : null,
    priceUsd: prices, wallets, events, observedAt, fetchedAt, verification: 'source-reported',
    warnings: ['BITCOIN_INCIDENT_ATTRIBUTION_SOURCE_REPORTED', 'REFERENCE_ROUTES_CAN_DUPLICATE_SHARED_TRANSACTION_OUTPUTS', ...(live ? [] : ['SAVED_BITCOIN_REFERENCE_SNAPSHOT'])], source: REFERENCE };
}
export async function bitcoinPanel() {
  try { return normalizeBitcoinReference(await fetchJson(REFERENCE), true); }
  catch { return normalizeBitcoinReference(seed.data, false); }
}
