/**
 * Recorded public observations for synchronous first paint and offline fallback.
 * No network, browser storage, credentials, or current-clock timestamps belong here.
 * Reference tuples expand once; every accessor returns an independent copy.
 */
import liveFile from './data/known-live.json' with { type: 'json' };
import multichainFile from './data/known-multichain.json' with { type: 'json' };
import newsFile from './data/known-news.json' with { type: 'json' };
import walletFile from './data/known-wallets.json' with { type: 'json' };
import manifest from './data/known-manifest.json' with { type: 'json' };
import type { Freshness, LiveChain, LiveEvent, LiveHolding, LiveSnapshot, LiveWallet, ProviderStatus, WalletSnapshot } from './live/types';
import type { MultiChainOverview } from './multichain/types';
import type { NewsResult, NewsScope } from './news/types';

export const KNOWN_BASELINE_WARNING = 'KNOWN_BASELINE_NOT_CURRENT';
export const KNOWN_BASELINE_CAPTURED_AT = manifest.capturedAt;
export const knownBaselineMetadata = manifest;

type ReferenceTuple = [string, string, string | null, number, number, number, number, string, number | null, number];
type EventTable = {
  format: 'reference-events-v1';
  addresses: (string | null)[];
  assets: [string, string | null, number | null][];
  classifications: (string | null)[];
  rows: (ReferenceTuple | LiveEvent)[];
};
type PackedLive = Omit<LiveSnapshot, 'events'> & { events: EventTable };
type Envelope<T> = { version: 1; capturedAt: string; provenance: Record<string, unknown>; data: T };
const packedLive = liveFile as unknown as Envelope<PackedLive>;
const recordedMultichain = multichainFile as unknown as Envelope<MultiChainOverview>;
const recordedNews = newsFile as unknown as Envelope<NewsResult>;
const recordedWallets = walletFile as unknown as Envelope<WalletSnapshot[]>;

function copy<T>(value: T): T { return structuredClone(value); }
function baselineFreshness(observedAt: string | null, checkedAt: string): Freshness {
  return { state: 'baseline', checkedAt, observedAt, reason: KNOWN_BASELINE_WARNING };
}
function markWallet(wallet: LiveWallet, capturedAt: string): LiveWallet {
  wallet.freshness = baselineFreshness(wallet.observedAt, capturedAt);
  for (const holding of wallet.holdings) {
    if (holding.freshness?.state !== 'baseline') holding.freshness = baselineFreshness(holding.observedAt, capturedAt);
  }
  return wallet;
}
function expandEvents(table: EventTable): LiveEvent[] {
  if (table.format !== 'reference-events-v1') throw new Error('UNKNOWN_BASELINE_EVENT_FORMAT');
  return table.rows.map(row => {
    if (!Array.isArray(row)) return copy(row);
    const [hash, sourceIndex, timestamp, fromIndex, toIndex, walletIndex, assetIndex, amount, usd, classificationIndex] = row;
    const [asset, tokenAddress, decimals] = table.assets[assetIndex];
    const wallet = table.addresses[walletIndex];
    return {
      id: `reference:${hash}:${wallet}:${sourceIndex}`, chain: 'ethereum', txHash: hash,
      blockNumber: null, blockHash: null, timestamp, logIndex: null,
      from: table.addresses[fromIndex], to: table.addresses[toIndex], wallet,
      asset, tokenAddress, decimals, amount, rawAmount: null, usd,
      classification: 'unknown', sourceClassification: table.classifications[classificationIndex],
      verification: 'source-reported', evidence: ['reference-feed'],
      source: 'https://binance-hack-watch.vercel.app/api/data', explorerUrl: `https://etherscan.io/tx/${hash}`,
      confirmations: null,
      warnings: ['REFERENCE_CLASSIFICATION_UNVERIFIED', 'SOURCE_AMOUNT_NOT_EXACT_INTEGER', 'TOKEN_IDENTITY_REQUIRES_RECEIPT'],
    };
  });
}

let decodedLive: LiveSnapshot | null = null;
let decodedMultichain: MultiChainOverview | null = null;
function liveBaseline(): LiveSnapshot {
  if (!decodedLive) {
    const { events, ...rest } = copy(packedLive.data);
    decodedLive = { ...rest, events: expandEvents(events) };
    decodedLive.freshness = baselineFreshness(decodedLive.observedAt, packedLive.capturedAt);
    for (const wallet of decodedLive.wallets) markWallet(wallet, packedLive.capturedAt);
    for (const token of decodedLive.tokens) token.freshness = baselineFreshness(token.observedAt, packedLive.capturedAt);
    for (const wallet of decodedLive.secondary.bitcoin?.wallets || []) markWallet(wallet, packedLive.capturedAt);
  }
  return decodedLive;
}
function multichainBaseline(): MultiChainOverview {
  if (!decodedMultichain) {
    decodedMultichain = copy(recordedMultichain.data);
    for (const wallet of decodedMultichain.wallets) markWallet(wallet, recordedMultichain.capturedAt);
  }
  return decodedMultichain;
}

/** Complete recorded route history, including a separate rejected-claim ledger. */
export function getKnownLiveSnapshot(): LiveSnapshot { return copy(liveBaseline()); }
/** Six documented seeds; available observations do not establish seed ownership. */
export function getKnownMultichainOverview(): MultiChainOverview { return copy(multichainBaseline()); }
/** The wider scope starts with the known incident subset until its sources refresh. */
export function getKnownNewsFeed(scope: NewsScope = 'incident'): NewsResult {
  const result = copy(recordedNews.data);
  result.scope = scope === 'all' ? 'all' : 'incident';
  if (result.scope === 'all') result.warnings.push('KNOWN_NEWS_INCIDENT_SUBSET_NOT_COMPLETE_ALL_NEWS');
  return result;
}
export function getKnownBaselineMetadata() { return copy(knownBaselineMetadata); }

function addressKey(chain: string, address: string): string {
  return `${chain}:${chain === 'ethereum' || chain === 'hyperliquid' ? address.toLowerCase() : address}`;
}
function belongsTo(event: LiveEvent, chain: LiveChain, address: string): boolean {
  if (event.chain !== chain) return false;
  const key = addressKey(chain, address);
  return [event.from, event.to, event.wallet].some(value => value && addressKey(chain, value) === key);
}
function observedTime(value: string | null): number { return value ? Date.parse(value) || 0 : 0; }
function holdingKey(holding: LiveHolding): string { return `${holding.tokenAddress || 'native'}:${holding.asset}`; }
function combineWalletBalances(older: LiveWallet, newer: LiveWallet): LiveWallet {
  const result = copy(newer);
  // Missing observations are not zero balances. Retained assets keep their own clocks.
  const byAsset = new Map<string, LiveHolding>();
  for (const holding of [...newer.holdings, ...older.holdings]) {
    const key = holdingKey(holding), previous = byAsset.get(key);
    if (!previous || observedTime(holding.observedAt) > observedTime(previous.observedAt)) byAsset.set(key, copy(holding));
  }
  result.holdings = [...byAsset.values()];
  const priced = result.holdings.filter(holding => holding.usd !== null);
  result.totalUsd = priced.length ? priced.reduce((total, holding) => total + (holding.usd || 0), 0) : null;
  return result;
}
function claimKey(event: LiveEvent): string {
  return [event.chain, event.txHash, event.from, event.to, event.asset, event.tokenAddress, event.amount].join(':');
}
function providerKey(provider: ProviderStatus): string {
  return `${provider.id}:${provider.checkedAt}:${provider.covers.join(',')}`;
}

/**
 * Exact recorded balances plus available touching events for the known 68 addresses.
 * Unknown addresses return null. No endpoint call or synthetic empty wallet is made.
 * An inspector history and a newer balance may have different observation times.
 */
export function getKnownWalletSnapshot(chain: LiveChain | string, address: string): WalletSnapshot | null {
  const live = liveBaseline(), multi = multichainBaseline();
  const key = addressKey(chain, address);
  const inspector = recordedWallets.data.find(item => addressKey(item.chain, item.address) === key);
  const sources = [
    { wallets: live.wallets, events: live.events, fetchedAt: live.fetchedAt, block: live.block, providers: live.providers, warnings: live.warnings },
    { wallets: live.secondary.bitcoin?.wallets || [], events: live.secondary.bitcoin?.events || [], fetchedAt: live.secondary.bitcoin?.fetchedAt || live.fetchedAt, block: null, providers: live.providers.filter(provider => provider.id.startsWith('bitcoin')), warnings: live.secondary.bitcoin?.warnings || [] },
    { wallets: multi.wallets, events: multi.events, fetchedAt: multi.fetchedAt, block: null, providers: multi.providers, warnings: multi.warnings },
  ];
  const source = sources.find(item => item.wallets.some(wallet => addressKey(wallet.chain, wallet.address) === key));
  const sourceWallet = source?.wallets.find(wallet => addressKey(wallet.chain, wallet.address) === key);
  if (!inspector && !sourceWallet) return null;
  const template = inspector ? copy(inspector) : null;
  if (template) markWallet(template.wallet, template.fetchedAt);
  let wallet = copy(sourceWallet || template!.wallet);
  if (template && sourceWallet) {
    const sourceNewer = observedTime(sourceWallet.observedAt) >= observedTime(template.wallet.observedAt);
    wallet = combineWalletBalances(sourceNewer ? template.wallet : sourceWallet, sourceNewer ? sourceWallet : template.wallet);
  }
  markWallet(wallet, recordedWallets.capturedAt);
  const rejected = new Set(live.rejectedEvents.map(claimKey));
  const eventMap = new Map<string, LiveEvent>();
  for (const event of [...(template?.events || []), ...(source?.events || [])]) {
    if (!belongsTo(event, wallet.chain, wallet.address) || event.verification === 'rejected' || (event.verification !== 'verified' && rejected.has(claimKey(event)))) continue;
    const previous = eventMap.get(event.id);
    if (!previous || event.verification === 'verified' || previous.verification !== 'verified') eventMap.set(event.id, copy(event));
  }
  const events = [...eventMap.values()].sort((a, b) => observedTime(b.timestamp) - observedTime(a.timestamp));
  const fetchedAt = [template?.fetchedAt, source?.fetchedAt].filter((value): value is string => Boolean(value)).sort().at(-1)!;
  const block = wallet.chain === 'ethereum' ? source?.block || template?.block || null : template?.block || null;
  const providers = [...new Map([...(template?.providers || []), ...(source?.providers || [])].map(provider => [providerKey(provider), copy(provider)])).values()];
  const warnings = [...new Set([...(template?.warnings || []), ...(source?.warnings || []), KNOWN_BASELINE_WARNING, 'KNOWN_WALLET_HISTORY_PARTIAL_NOT_A_COMPLETE_ADDRESS_INDEX', 'KNOWN_BALANCES_AND_HISTORY_CAN_HAVE_DIFFERENT_OBSERVATION_TIMES', 'TRANSFER_ROWS_ARE_NOT_ADDITIVE_SALE_PROCEEDS'])];
  const frontier = events.filter(event => event.from && addressKey(event.chain, event.from) === key && event.to && addressKey(event.chain, event.to) !== key && event.verification !== 'unverified').slice(0, 100).map(event => ({ address: event.to!, chain: event.chain, txHash: event.txHash, asset: event.asset, amount: event.amount, verification: event.verification }));
  return {
    mode: 'snapshot', chain: wallet.chain, address: wallet.address, fetchedAt, observedAt: wallet.observedAt,
    freshness: baselineFreshness(wallet.observedAt, recordedWallets.capturedAt), block, wallet, events, frontier,
    providers, warnings,
    cursor: { next: template?.cursor.next || null, complete: false, fromBlock: template?.cursor.fromBlock ?? null, toBlock: template?.cursor.toBlock ?? block?.number ?? null },
  };
}
