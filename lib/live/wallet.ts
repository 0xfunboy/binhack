import { decimal, isAddress, isHash } from '../chain/codec';
import { ChainError, errorCode } from '../chain/rpc';
import { createLiveRpc } from './rpc';
import { decodeExplorerTransaction } from '../chain/explorer';
import { bitcoinWallet } from './bitcoin';
import { baseEvent, latestBlock, refreshWalletBalances } from './ethereum';
import { CANONICAL, tokenRegistry } from './registry';
import { seedReference } from './reference';
import { amount, fetchJson, integer, iso, list, measured, nonnegative, record, text, unique, usd } from './utils';
import { mergeWallet } from './merge';
import type { LiveBlock, LiveEvent, LiveHolding, LiveWallet, ProviderStatus, WalletSnapshot } from './types';

interface WalletCursor { v: 1; address: string; token: { index: number; block_number: number } | null; native: number | null; internal: number | null; toBlock: number }
export function encodeWalletCursor(value: WalletCursor) { return btoa(JSON.stringify(value)); }
export function decodeWalletCursor(raw: string, address: string): WalletCursor {
  try {
    if (raw.length > 1500) throw new Error(); const row = record(JSON.parse(atob(raw)));
    if (row.v !== 1 || row.address !== address || integer(row.toBlock) === null) throw new Error();
    const page = (value: unknown) => value === null ? null : integer(value) !== null && Number(value) >= 1 && Number(value) <= 10_000 ? Number(value) : undefined;
    const native = page(row.native), internal = page(row.internal); if (native === undefined || internal === undefined) throw new Error();
    const tokenRow = record(row.token);
    if (row.token !== null && (integer(tokenRow.index) === null || integer(tokenRow.block_number) === null)) throw new Error();
    return { v: 1, address, native, internal, toBlock: Number(row.toBlock), token: row.token === null ? null : { index: Number(tokenRow.index), block_number: Number(tokenRow.block_number) } };
  } catch { throw new ChainError('INVALID_WALLET_CURSOR', 400); }
}
export function decodeIndexedToken(value: unknown, address: string, head: number | null): LiveEvent | null {
  const row = record(value), token = record(row.token), total = record(row.total);
  const contract = typeof token.address_hash === 'string' ? token.address_hash.toLowerCase() : null;
  const from = text(record(row.from).hash).toLowerCase(), to = text(record(row.to).hash).toLowerCase();
  const hash = row.transaction_hash, blockNumber = integer(row.block_number), index = integer(row.log_index);
  if (!isAddress(contract) || !isAddress(from) || !isAddress(to) || !isHash(hash) || blockNumber === null || index === null || !/^\d+$/.test(String(total.value)) || BigInt(String(total.value)) <= BigInt(0) || (from !== address && to !== address) || (head !== null && blockNumber > head)) return null;
  const identity = CANONICAL[contract], rawAmount = String(total.value);
  const decimals = identity?.decimals ?? integer(total.decimals);
  if (decimals !== null && decimals > 36) return null;
  const quantity = decimal(rawAmount, decimals ?? 0);
  return { ...baseEvent(hash.toLowerCase()), id: `${hash.toLowerCase()}:log:${index}`, from, to, wallet: address,
    asset: identity?.symbol || `UNKNOWN ${contract.slice(0, 8)}`, tokenAddress: contract, decimals, amount: quantity, rawAmount, usd: null,
    timestamp: iso(row.timestamp), blockNumber, blockHash: isHash(row.block_hash) ? row.block_hash.toLowerCase() : null, logIndex: index,
    confirmations: head === null ? null : head - blockNumber + 1, verification: identity ? 'source-reported' : 'unverified',
    evidence: ['blockscout-indexed-erc20-log', identity ? 'canonical-token-contract' : 'unrecognized-token-contract'], source: 'https://eth.blockscout.com',
    warnings: identity ? ['EXPLORER_INDEXED_TRANSFER_RECEIPT_NOT_INDEPENDENTLY_CHECKED'] : ['TOKEN_IDENTITY_UNVERIFIED_NO_VALUATION', 'ERC20_LOG_IS_NOT_NATIVE_ETH'] };
}
export function indexedHoldings(raw: unknown): LiveHolding[] {
  return list(raw).slice(0, 100).flatMap(value => {
    const row = record(value), token = record(row.token); const address = text(token.address_hash).toLowerCase();
    if (!isAddress(address) || token.type !== 'ERC-20' || !/^\d+$/.test(String(row.value))) return [];
    const identity = CANONICAL[address]; const decimals = identity?.decimals ?? integer(token.decimals);
    if (decimals === null || decimals > 36) return [];
    const quantity = decimal(String(row.value), decimals), price = identity ? nonnegative(token.exchange_rate) : null;
    return [{ asset: identity?.symbol || `UNKNOWN ${address.slice(0, 8)}`, tokenAddress: address, amount: quantity, rawAmount: String(row.value), decimals,
      usd: usd(quantity, price), priceUsd: price, priceOrigin: 'https://eth.blockscout.com', verification: 'source-reported', observedAt: null }];
  });
}

export async function inspectWallet(params: URLSearchParams, previous?: WalletSnapshot | null): Promise<WalletSnapshot> {
  const chain = params.get('chain') || 'ethereum', address = params.get('address') || '';
  if (chain === 'bitcoin') return bitcoinWallet(address, params.get('cursor'));
  if (chain !== 'ethereum' || !isAddress(address)) throw new ChainError('INVALID_CHAIN_OR_ADDRESS', 400);
  const normalized = address.toLowerCase(); const cursor = params.get('cursor') ? decodeWalletCursor(params.get('cursor')!, normalized) : null;
  const fetchedAt = new Date().toISOString(), rpc = createLiveRpc({ deadline: Date.now() + 22_000 });
  const providers: ProviderStatus[] = [], warnings: string[] = [];
  let block: LiveBlock | null = null;
  const head = await measured('ethereum-rpc', ['chain-checkpoint', 'wallet-balances'], () => latestBlock(rpc)); providers.push(head.provider); block = head.value;
  const ceiling = block ? Math.min(cursor?.toBlock ?? block.number, block.number) : cursor?.toBlock ?? 99_999_999;
  if (!block) warnings.push('EXPLORER_CHECKPOINT_UNVERIFIED');
  const tokenQuery = new URLSearchParams({ type: 'ERC-20', filter: 'from' });
  if (cursor?.token) { tokenQuery.set('index', String(cursor.token.index)); tokenQuery.set('block_number', String(cursor.token.block_number)); }
  const accountUrl = (action: string, page: number) => `https://eth.blockscout.com/api?${new URLSearchParams({ module: 'account', action, address: normalized, startblock: '0', endblock: String(ceiling), sort: 'desc', page: String(page), offset: '50' })}`;
  const requests = [
    measured('blockscout-balances', ['erc20-holdings'], () => fetchJson(`https://eth.blockscout.com/api/v2/addresses/${normalized}/token-balances`)),
    cursor && cursor.token === null ? Promise.resolve(null) : measured('blockscout-transfers', ['erc20-outgoing-history'], () => fetchJson(`https://eth.blockscout.com/api/v2/addresses/${normalized}/token-transfers?${tokenQuery}`)),
    cursor && cursor.native === null ? Promise.resolve(null) : measured('blockscout-native', ['external-eth-history'], () => fetchJson(accountUrl('txlist', cursor?.native || 1))),
    cursor && cursor.internal === null ? Promise.resolve(null) : measured('blockscout-internal', ['internal-eth-history'], () => fetchJson(accountUrl('txlistinternal', cursor?.internal || 1))),
  ];
  const results = await Promise.all(requests);
  for (const result of results) if (result) { providers.push(result.provider); if (!result.value) warnings.push(result.provider.error || 'EXPLORER_UNAVAILABLE'); }
  const holdings = results[0]?.value ? indexedHoldings(results[0].value) : [];
  if (results[0]?.value && !Array.isArray(results[0].value)) warnings.push('TOKEN_BALANCE_EXPLORER_RESPONSE_INCOMPLETE');
  const walletBase: LiveWallet = { address: normalized, chain: 'ethereum', label: normalized.slice(0, 12), attribution: 'user-requested', holdings, totalUsd: null, verification: 'source-reported', observedAt: null, explorerUrl: `https://etherscan.io/address/${normalized}` };
  const wallet = mergeWallet(previous?.wallet, walletBase, { checkedAt: fetchedAt, sourceFresh: Array.isArray(results[0]?.value) });
  const registry = tokenRegistry(seedReference().tokens);
  if (block) try { warnings.push(...await refreshWalletBalances(rpc, [wallet], block, registry)); } catch (error) { warnings.push('WALLET_BALANCE_RPC_PARTIAL', errorCode(error)); }
  const events: LiveEvent[] = [];
  let nextToken: WalletCursor['token'] = null, native: number | null = null, internal: number | null = null, complete = true;
  if (results[1]) {
    if (!results[1].value) { complete = false; nextToken = cursor?.token || { index: 2147483647, block_number: ceiling }; }
    else { const data = record(results[1].value);
      if (!Array.isArray(data.items) || (data.next_page_params !== null && (integer(record(data.next_page_params).index) === null || integer(record(data.next_page_params).block_number) === null))) {
        complete = false; warnings.push('TOKEN_EXPLORER_RESPONSE_INCOMPLETE'); nextToken = cursor?.token || { index: 2147483647, block_number: ceiling };
      }
      for (const row of list(data.items)) { const event = decodeIndexedToken(row, normalized, ceiling); if (event) events.push(event); }
      const next = record(data.next_page_params); if (integer(next.index) !== null && integer(next.block_number) !== null) nextToken = { index: Number(next.index), block_number: Number(next.block_number) };
    }
  }
  for (const [index, isInternal] of [[2, false], [3, true]] as const) {
    const result = results[index]; if (!result) continue;
    if (!result.value) { complete = false; if (isInternal) internal = cursor?.internal || 1; else native = cursor?.native || 1; continue; }
    const data = record(result.value), rows = list(data.result);
    if (data.status === '2') { complete = false; result.provider.state = 'partial'; warnings.push('NATIVE_EXPLORER_INDEXING_PARTIAL'); }
    if (!Array.isArray(data.result)) { complete = false; warnings.push('NATIVE_EXPLORER_RESPONSE_INCOMPLETE'); if (isInternal) internal = cursor?.internal || 1; else native = cursor?.native || 1; continue; }
    for (const raw of rows) {
      const edge = decodeExplorerTransaction(record(raw) as Record<string, string>, isInternal);
      if (!edge || edge.blockNumber > ceiling || (edge.from !== normalized && edge.to !== normalized)) continue;
      events.push({ ...baseEvent(edge.txHash), id: edge.id, from: edge.from, to: edge.to, wallet: normalized, amount: edge.amount, rawAmount: edge.rawAmount, blockNumber: edge.blockNumber,
        blockHash: edge.blockHash || null, timestamp: edge.timestamp, confirmations: block ? block.number - edge.blockNumber + 1 : null,
        verification: 'source-reported', evidence: [edge.evidence], source: 'https://eth.blockscout.com', warnings: ['EXPLORER_INDEXED_NATIVE_TRANSFER_NOT_INDEPENDENTLY_TRACED'] });
    }
    const currentPage = isInternal ? cursor?.internal || 1 : cursor?.native || 1;
    const nextPage = data.status === '2' ? currentPage : rows.length >= 50 ? currentPage + 1 : null;
    if (isInternal) internal = nextPage; else native = nextPage;
  }
  const next = nextToken || native || internal ? encodeWalletCursor({ v: 1, address: normalized, token: nextToken, native, internal, toBlock: ceiling }) : null;
  events.sort((a, b) => (b.blockNumber || 0) - (a.blockNumber || 0) || (b.logIndex || 0) - (a.logIndex || 0));
  const eligible = events.filter(e => e.from === normalized && e.to && e.to !== normalized && e.verification !== 'unverified');
  return { mode: block && complete ? 'live' : 'degraded', chain: 'ethereum', address: normalized, fetchedAt, observedAt: block?.timestamp || null, block, wallet,
    events, frontier: eligible.slice(0, 100).map(e => ({ address: e.to!, chain: 'ethereum', txHash: e.txHash, asset: e.asset, amount: e.amount, verification: e.verification })),
    providers, warnings: unique([...warnings, 'EXPLORER_HISTORY_REQUIRES_TRANSACTION_PROOF_FOR_VERIFIED_STATUS', 'ADDRESS_OWNERSHIP_NOT_INFERRED']),
    cursor: { next, complete: complete && next === null, fromBlock: 0, toBlock: block || cursor ? ceiling : null } };
}
