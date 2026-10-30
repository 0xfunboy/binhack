import type { LiveEvent, WalletSnapshot } from '../live/types';
import { array, cursorDecode, cursorEncode, eventBase, holding, integer, isSignature, isSolanaAddress, measured, MonitorError, rawInteger, record, snapshot, timestamp, units, walletBase } from './common';
import { createPublicRpcPool, rpcErrorCode, rpcFailureWarnings } from './public-rpc';
import { multichainConfig } from './config';

const RPC = 'https://api.mainnet-beta.solana.com';
const publicEndpoints = [
  { id: 'solana-official', url: RPC },
  { id: 'solana-publicnode', url: 'https://solana-rpc.publicnode.com' },
];
let configuredUrl: string | null = null;
let pool = createPublicRpcPool(publicEndpoints, 350);
function currentPool() {
  const configured = multichainConfig().solanaRpcUrl;
  if (configured !== configuredUrl) {
    configuredUrl = configured;
    pool = createPublicRpcPool(configured ? [{ id: 'solana-configured', url: configured, source: 'configured-solana-rpc' }, ...publicEndpoints] : publicEndpoints, 350);
  }
  return pool;
}
const SYSTEM = '11111111111111111111111111111111';
const PAGE = 20;
const transactionCache = new Map<string, { at: number; events: LiveEvent[]; source: string }>();
async function rpc(method: string, params: unknown[], deadline: number) {
  return currentPool().read({ jsonrpc: '2.0', id: 1, method, params }, raw => {
    const body = record(raw);
    if (body.error) throw new MonitorError(rpcErrorCode('SOLANA', record(body.error).code));
    if (body.id !== 1 || !Object.hasOwn(body, 'result') || body.result === null) throw new MonitorError('SOLANA_RPC_RESPONSE_UNAVAILABLE');
    return body.result;
  }, deadline);
}

/** Only committed top-level System Program transfers. A readonly account mention is not activity. */
export function decodeSolanaTransaction(raw: unknown, signature: string, subject: string, source = RPC): LiveEvent[] {
  const tx = record(raw), meta = record(tx.meta), transaction = record(tx.transaction), message = record(transaction.message);
  if (meta.err !== null || array(transaction.signatures)[0] !== signature || integer(tx.slot) === null || !Array.isArray(message.instructions)) return [];
  return message.instructions.flatMap((value, index) => {
    const instruction = record(value), parsed = record(instruction.parsed), info = record(parsed.info);
    if (instruction.programId !== SYSTEM || !['transfer', 'transferWithSeed', 'createAccount', 'createAccountWithSeed'].includes(String(parsed.type))) return [];
    const from = info.source, to = parsed.type === 'createAccount' || parsed.type === 'createAccountWithSeed' ? info.newAccount : info.destination;
    const amount = rawInteger(info.lamports);
    if (!isSolanaAddress(from) || !isSolanaAddress(to) || amount === null || amount === '0' || (from !== subject && to !== subject)) return [];
    return [{ ...eventBase('solana', signature, subject, source), id: `solana:${signature}:instruction:${index}`, from, to, asset: 'SOL', decimals: 9,
      rawAmount: amount, amount: units(amount, 9), timestamp: timestamp(tx.blockTime), blockNumber: integer(tx.slot), logIndex: index,
      evidence: ['solana-finalized-json-parsed-transaction', 'successful-top-level-system-instruction'],
      warnings: ['ADDRESS_CONTROL_NOT_INFERRED', 'TRANSFER_IS_NOT_A_SALE', 'SOLANA_SLOT_IS_NOT_ETHEREUM_BLOCK_HEIGHT'] }];
  });
}

export async function solanaWallet(address: string, cursor: string | null, label?: string): Promise<WalletSnapshot> {
  if (!isSolanaAddress(address)) throw new MonitorError('INVALID_SOLANA_ADDRESS', 400);
  const position = cursorDecode(cursor, 'solana', address);
  if (position !== null && !isSignature(position)) throw new MonitorError('INVALID_SOLANA_CURSOR', 400);
  const at = new Date().toISOString(), deadline = Date.now() + 22_000, wallet = walletBase('solana', address, label);
  const [balance, history] = await Promise.all([
    measured('solana-finalized-balance', ['solana-native-balance'], async () => {
      const read = await rpc('getBalance', [address, { commitment: 'finalized' }], deadline), result = record(read.value);
      if (rawInteger(result.value) === null || integer(record(result.context).slot) === null) throw new MonitorError('SOLANA_BALANCE_INVALID');
      return { raw: rawInteger(result.value)!, slot: integer(record(result.context).slot)!, read };
    }),
    measured('solana-signatures', ['solana-recent-transaction-signatures'], async () => {
      const read = await rpc('getSignaturesForAddress', [address, { limit: PAGE, commitment: 'finalized', ...(position ? { before: position } : {}) }], deadline), result = read.value;
      if (!Array.isArray(result) || result.length > PAGE || result.some(value => !isSignature(record(value).signature))) throw new MonitorError('SOLANA_SIGNATURES_INVALID');
      return { entries: result, read };
    }),
  ]);
  if (balance.value) wallet.holdings.push(holding('SOL', balance.value.raw, 9, at));
  const providers = [balance.provider, history.provider];
  const warnings = ['ATTRIBUTION_SOURCE_REPORTED_OR_USER_REQUESTED', 'NATIVE_SOL_ONLY_SPL_TOKENS_NOT_INDEXED', 'SOLANA_INNER_INSTRUCTIONS_AND_RENT_REFUNDS_NOT_INDEXED', 'ACCOUNT_MENTIONS_AND_MEMOS_ARE_NOT_FUND_MOVEMENTS', 'LIMITED_RECENT_HISTORY_PAGE'];
  if (multichainConfig().invalidSolanaRpcUrl) warnings.push('SOLANA_RPC_URL_INVALID_USING_PUBLIC_FALLBACKS');
  if (balance.value) { balance.provider.covers.push(`rpc:${balance.value.read.source}`); warnings.push(...rpcFailureWarnings('SOLANA', balance.value.read.failures)); }
  if (history.value) { history.provider.covers.push(`rpc:${history.value.read.source}`); warnings.push(...rpcFailureWarnings('SOLANA', history.value.read.failures)); }
  const events: LiveEvent[] = []; let failed = false;
  if (history.value) {
    const entries = history.value.entries;
    let index = 0;
    await Promise.all(Array.from({ length: Math.min(2, entries.length) }, async () => {
      while (index < entries.length) {
        const row = record(entries[index++]); if (row.err !== null) continue;
        const hash = String(row.signature);
        try {
          const key = `${address}:${hash}`, cached = transactionCache.get(key);
          if (cached && Date.now() - cached.at < 600_000) {
            events.push(...cached.events); history.provider.covers.push(`transaction-rpc:${cached.source}`);
            warnings.push('SOLANA_FINALIZED_TRANSACTION_DETAILS_CACHED'); continue;
          }
          const read = await rpc('getTransaction', [hash, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }], deadline), tx = record(read.value);
          if (array(record(tx.transaction).signatures)[0] !== hash || !Object.hasOwn(record(tx.meta), 'err') || !Array.isArray(record(record(tx.transaction).message).instructions)) throw new MonitorError('SOLANA_TRANSACTION_MISMATCH');
          const decoded = decodeSolanaTransaction(tx, hash, address, read.source);
          events.push(...decoded); history.provider.covers.push(`transaction-rpc:${read.source}`); warnings.push(...rpcFailureWarnings('SOLANA', read.failures));
          transactionCache.set(key, { at: Date.now(), events: decoded, source: read.source });
          if (transactionCache.size > 300) transactionCache.delete(transactionCache.keys().next().value!);
        } catch (error) { failed = true; warnings.push(error instanceof MonitorError ? error.code : 'SOLANA_TRANSACTION_DETAILS_UNAVAILABLE'); }
      }
    }));
    if (failed) { history.provider.state = 'partial'; warnings.push('SOLANA_TRANSACTION_DETAILS_PARTIAL_RETRY_PAGE'); }
  }
  history.provider.covers = [...new Set(history.provider.covers)];
  const last = record(history.value?.entries.at(-1)).signature;
  const next = failed || !history.value ? cursorEncode('solana', address, position) : history.value.entries.length === PAGE && isSignature(last) ? cursorEncode('solana', address, last) : null;
  return snapshot(wallet, events, providers, warnings, { next, complete: !!history.value && !failed && next === null, fromBlock: null, toBlock: balance.value?.slot ?? null }, at);
}
