import { isAddress, isHash } from '../chain/codec';
import { ChainError } from '../chain/rpc';
import { createLiveRpc } from './rpc';
import { bitcoinTransaction } from './bitcoin';
import { latestBlock, proveEthereumTransaction } from './ethereum';
import { seedReference } from './reference';
import { tokenRegistry } from './registry';
import { measured, record } from './utils';
import type { TransactionSnapshot } from './types';

export async function inspectTransaction(params: URLSearchParams): Promise<TransactionSnapshot> {
  const chain = params.get('chain') || 'ethereum', hash = params.get('hash')?.toLowerCase() || '';
  if (chain === 'bitcoin') return bitcoinTransaction(hash);
  if (chain !== 'ethereum' || !isHash(hash)) throw new ChainError('INVALID_TRANSACTION_HASH_OR_CHAIN', 400);
  const fetchedAt = new Date().toISOString(), rpc = createLiveRpc(), reference = seedReference();
  const result = await measured('ethereum-rpc', ['transaction-receipt', 'native-value-traces', 'factory-registered-swaps'], async () => {
    const block = await latestBlock(rpc);
    const tx = record(await rpc<unknown>('eth_getTransactionByHash', [hash]));
    const subjects = new Set(reference.wallets.map(w => w.address));
    if (isAddress(tx.from)) subjects.add(tx.from.toLowerCase());
    if (isAddress(tx.to)) subjects.add(tx.to.toLowerCase());
    const subject = params.get('address'); if (subject && !isAddress(subject)) throw new ChainError('INVALID_ADDRESS', 400); if (subject) subjects.add(subject.toLowerCase());
    return proveEthereumTransaction(rpc, hash, tokenRegistry(reference.tokens), subjects, block.number, new Map(reference.tokens.map(t => [t.tokenAddress, t.priceUsd])), true);
  });
  return { mode: result.value?.nativeComplete ? 'live' : 'degraded', coverage: { tokenLogs: Boolean(result.value), nativeTraces: result.value?.nativeComplete || false, canonical: Boolean(result.value), blockHash: result.value?.blockHash || null }, chain: 'ethereum', txHash: hash, fetchedAt, observedAt: result.value?.timestamp || null,
    events: result.value?.events || [], rejectedEvents: [], providers: [result.provider], warnings: result.value?.warnings || [result.provider.error || 'TRANSACTION_PROOF_UNAVAILABLE'],
    verification: result.value ? 'verified' : 'unverified', explorerUrl: `https://etherscan.io/tx/${hash}` };
}
