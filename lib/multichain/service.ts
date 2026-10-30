import type { WalletSnapshot } from '../live/types';
import { cursorDecode, integer, isSignature, isSolanaAddress, isXrpAddress, MonitorError, record, tronHex, walletBase } from './common';
import { mergeKnownEvents, mergeWalletSnapshots } from './merge';
import { solanaWallet } from './solana';
import { tronWallet } from './tron';
import { xrpWallet } from './xrp';
import type { AdditionalChain, MultiChainOverview } from './types';

export const MULTICHAIN_SEEDS: readonly { chain: AdditionalChain; address: string; label: string }[] = [
  { chain: 'tron', address: 'TG5iBMQPrDzJJAUM8GMVBf1hRaJ1wvzsGi', label: 'Tron reported receiver' },
  { chain: 'tron', address: 'TPBkSjkCMn2ckrMuAP8n2J1jdjbw76bKN4', label: 'Tron observed USDT recipient' },
  { chain: 'tron', address: 'TSpe5HC3PRD2svJcr1YoGszhHk2mtkyZ8A', label: 'TRX reported holder 01' },
  { chain: 'tron', address: 'TRBdWqHnDVSZCVGfgHdKFLQPirQcA2PRki', label: 'TRX reported holder 02' },
  { chain: 'solana', address: 'AffzFDKZbyMiU11zmVBoAqD25ugpr7xoWWyRyGigBEaU', label: 'Solana reported receiver' },
  { chain: 'xrp', address: 'rK21t6nGLy4MNDqhvy3pGwcLFy25qgfzMx', label: 'XRPL reported receiver' },
];
export const ATTRIBUTION_SOURCE = {
  title: 'Bitquery investigation',
  url: 'https://bitquery.io/investigations/binance-hack',
  note: 'Address attribution is reported by Bitquery. Solana and XRPL links to this incident are inferred from timing and transaction structure. Chain balances and transfers do not prove common ownership.',
};
const cache = new Map<string, { at: number; value: WalletSnapshot }>();
const cacheKey = (chain: AdditionalChain, address: string, cursor: string | null = null) => `${chain}:${address}:${cursor || ''}`;
const labelFor = (chain: AdditionalChain, address: string) => MULTICHAIN_SEEDS.find(seed => seed.chain === chain && seed.address === address)?.label;
function save(key: string, value: WalletSnapshot, at: number) {
  cache.set(key, { at, value });
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
}

/** Only completed data is shared. No request can await another request's I/O promise. */
export function restoreMultichainWallet(value: WalletSnapshot) {
  const key = cacheKey(value.chain as AdditionalChain, value.address), old = cache.get(key);
  save(key, old ? mergeWalletSnapshots(value, old.value) : value, old?.at || 0);
}

export function markMultichainStorageWarning(chain: AdditionalChain, address: string, warning: string) {
  const key = cacheKey(chain, address), stored = cache.get(key);
  if (stored) save(key, { ...stored.value, warnings: [...new Set([...stored.value.warnings, warning])] }, stored.at);
}

export function multichainNeedsRefresh(chain: AdditionalChain, address: string, cursor: string | null = null) {
  const value = cache.get(cacheKey(chain, address, cursor));
  return !value || Date.now() - value.at >= 60_000;
}

export function pendingMultichainWallet(chain: AdditionalChain, address: string, cursor: string | null = null, error = 'REFRESH_PENDING'): WalletSnapshot {
  const at = new Date().toISOString();
  return { mode: 'degraded', chain, address, fetchedAt: at, observedAt: null, block: null,
    wallet: walletBase(chain, address, labelFor(chain, address)), events: [], frontier: [],
    providers: [{ id: `${chain}-refresh`, state: 'unavailable', checkedAt: at, latencyMs: 0, error, covers: [`${chain}-wallet`] }],
    warnings: [error, 'NO_NEW_BALANCE_OBSERVATION', 'ADDRESS_OWNERSHIP_NOT_INFERRED'],
    cursor: { next: cursor, complete: false, fromBlock: null, toBlock: null },
    freshness: { state: 'retained', checkedAt: at, observedAt: null, reason: error } };
}

export function getStoredMultichainWallet(chain: AdditionalChain, address: string, cursor: string | null = null): WalletSnapshot {
  const page = cache.get(cacheKey(chain, address, cursor));
  const stored = page || cache.get(cacheKey(chain, address));
  if (!stored) return pendingMultichainWallet(chain, address, cursor);
  const value = structuredClone(stored.value);
  if (page && Date.now() - page.at < 60_000) return value;
  const reason = cursor && !page ? 'REQUESTED_HISTORY_PAGE_PENDING' : 'REFRESH_PENDING';
  value.mode = 'snapshot';
  value.wallet.holdings = value.wallet.holdings.map(holding => ({ ...holding, freshness: {
    state: holding.freshness?.state === 'baseline' ? 'baseline' : 'retained', checkedAt: value.fetchedAt, observedAt: holding.observedAt, reason,
  } }));
  value.wallet.freshness = { state: value.wallet.freshness?.state === 'baseline' ? 'baseline' : 'retained', checkedAt: value.fetchedAt, observedAt: value.wallet.observedAt, reason };
  value.freshness = { ...value.wallet.freshness };
  value.providers = value.providers.map(provider => provider.state === 'ok' ? { ...provider, state: 'cached', error: reason } : provider);
  value.warnings = [...new Set([...value.warnings, reason, 'LAST_KNOWN_BALANCES_ARE_DATED_NOT_CURRENT_TOTALS'])];
  if (cursor && !page) value.cursor = { next: cursor, complete: false, fromBlock: null, toBlock: null };
  return value;
}

export async function validateMultichainRequest(chain: AdditionalChain, address: string, cursor: string | null) {
  if (chain === 'tron') await tronHex(address);
  else if (chain === 'solana' ? !isSolanaAddress(address) : !isXrpAddress(address)) throw new MonitorError('INVALID_MULTICHAIN_ADDRESS', 400);
  const position = cursorDecode(cursor, chain, address);
  if (position === null) return;
  if (chain === 'solana' && !isSignature(position)) throw new MonitorError('INVALID_SOLANA_CURSOR', 400);
  if (chain === 'xrp' && (integer(record(position).ledger) === null || integer(record(position).seq) === null)) throw new MonitorError('INVALID_XRPL_CURSOR', 400);
  if (chain === 'tron') {
    const page = record(position);
    if (!['native', 'token'].every(key => page[key] === null || typeof page[key] === 'string' && /^[a-zA-Z0-9_-]{1,700}$/.test(String(page[key])))) throw new MonitorError('INVALID_TRON_CURSOR', 400);
  }
}

export async function getMultichainWallet(chain: AdditionalChain, address: string, cursor: string | null = null, force = false): Promise<WalletSnapshot> {
  const key = cacheKey(chain, address, cursor);
  const stored = cache.get(key);
  if (!force && stored && Date.now() - stored.at < 60_000) return structuredClone(stored.value);
  await validateMultichainRequest(chain, address, cursor);
  const label = labelFor(chain, address);
  const read = chain === 'tron' ? tronWallet : chain === 'solana' ? solanaWallet : xrpWallet;
  let incoming: WalletSnapshot;
  try { incoming = await read(address, cursor, label); }
  catch (error) {
    if (error instanceof MonitorError && error.status === 400) throw error;
    incoming = pendingMultichainWallet(chain, address, cursor, error instanceof MonitorError ? error.code : 'WALLET_REFRESH_UNAVAILABLE');
  }
  const latest = cache.get(cacheKey(chain, address));
  const value = mergeWalletSnapshots(stored?.value || latest?.value, incoming);
  save(key, value, Date.now());
  if (cursor && latest) {
    // Historical-page navigation can add evidence/balances, but must not move the latest-page cursor.
    const combined = mergeWalletSnapshots(latest.value, value);
    save(cacheKey(chain, address), { ...combined, cursor: latest.value.cursor }, latest.at);
  } else if (cursor) {
    save(cacheKey(chain, address), { ...value, cursor: { next: null, complete: false, fromBlock: null, toBlock: null },
      warnings: [...value.warnings, 'LATEST_HISTORY_PAGE_NOT_YET_REQUESTED'] }, 0);
  }
  return structuredClone(value);
}

export function composeMultichainOverview(results: WalletSnapshot[]): MultiChainOverview {
  const fetchedAt = results.map(result => result.fetchedAt).sort().at(-1) || new Date().toISOString();
  const mode = results.every(result => result.mode === 'live') ? 'live' : 'degraded';
  return { mode, fetchedAt, wallets: results.map(result => result.wallet), events: mergeKnownEvents([], results.flatMap(result => result.events)),
    providers: [...new Map(results.flatMap(result => result.providers).map(provider => [JSON.stringify(provider), provider])).values()],
    warnings: [...new Set(['THIS_IS_NOT_COVERAGE_OF_ALL_TEN_REPORTED_INCIDENT_CHAINS', 'NO_USD_TOTAL_OR_UNIQUE_STOLEN_BALANCE_INFERRED', ...results.flatMap(result => result.warnings)])],
    attributionSource: ATTRIBUTION_SOURCE,
    freshness: { state: mode === 'live' ? 'fresh' : results.every(result => result.freshness?.state === 'baseline') ? 'baseline' : 'retained', checkedAt: fetchedAt,
      observedAt: results.map(result => result.observedAt).filter((value): value is string => !!value).sort()[0] || null, reason: mode === 'live' ? null : 'LAST_KNOWN_OBSERVATIONS_RETAINED' } };
}

export function getStoredMultichainOverview(): MultiChainOverview {
  return composeMultichainOverview(MULTICHAIN_SEEDS.map(seed => getStoredMultichainWallet(seed.chain, seed.address)));
}

export async function getMultichainOverview(): Promise<MultiChainOverview> {
  const settled = await Promise.allSettled(MULTICHAIN_SEEDS.map(seed => getMultichainWallet(seed.chain, seed.address)));
  return composeMultichainOverview(settled.map((result, index) => result.status === 'fulfilled' ? result.value : getStoredMultichainWallet(MULTICHAIN_SEEDS[index].chain, MULTICHAIN_SEEDS[index].address)));
}

export function parseMultichainQuery(url: string): { chain: AdditionalChain; address: string; cursor: string | null } | null {
  const params = new URL(url).searchParams, keys = [...params.keys()];
  if (new Set(keys).size !== keys.length || keys.some(key => !['chain', 'address', 'cursor'].includes(key)) || params.toString().length > 3000) throw new MonitorError('INVALID_MULTICHAIN_QUERY', 400);
  if (!keys.length) return null;
  const chain = params.get('chain'), address = params.get('address');
  if (!['tron', 'solana', 'xrp'].includes(chain || '') || !address || address.length > 90) throw new MonitorError('INVALID_MULTICHAIN_ADDRESS_OR_CHAIN', 400);
  return { chain: chain as AdditionalChain, address, cursor: params.get('cursor') };
}
