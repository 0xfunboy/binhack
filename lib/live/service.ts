import { hex, isAddress, isHash } from '../chain/codec';
import { errorCode } from '../chain/rpc';
import { createLiveRpc } from './rpc';
import { bitcoinPanel } from './bitcoin';
import { latestBlock, proveEthereumTransaction, reconcileClaim, refreshWalletBalances, reportedTokenTotals, scanEthereum, type ReceiptProof } from './ethereum';
import { getReference, seedReference } from './reference';
import { CANONICAL, tokenRegistry } from './registry';
import { boundedMapSet, fetchJson, iso, list, measured, record, REFRESH_MS, text, unique } from './utils';
import type { HyperliquidPanel, LiveActivityBucket, LiveBlock, LiveEvent, LiveSnapshot, ProviderStatus } from './types';
import verifiedSeed from './verified-seed.json';
import { LivePersistenceError, retainNewestEvents, validatePersistentState } from './state';
import { bounded } from './lifecycle';
import { mergeLiveSnapshots, mergeWallet } from './merge';

export interface PersistedLiveState {
  version: 1; updatedAt: string; checkpoint: number | null;
  events: LiveEvent[]; rejectedEvents: LiveEvent[]; trackedWallets: string[];
}
export interface LiveStore { load(): Promise<unknown>; save(state: PersistedLiveState): Promise<void> }
export function activityBuckets(events: LiveEvent[], now = Date.now()): LiveActivityBucket[] {
  const duration = 15 * 60_000, start = Math.floor(now / duration) * duration - 23 * duration;
  const buckets = Array.from({ length: 24 }, (_, index) => ({ start: new Date(start + index * duration).toISOString(), end: new Date(start + (index + 1) * duration).toISOString(), verifiedTransfers: 0, verifiedSwaps: 0, reportedEvents: 0, verifiedTransferUsd: null as number | null }));
  const swapHashes = new Set<string>();
  for (const event of events) {
    if (!event.timestamp || event.verification === 'rejected') continue;
    const index = Math.floor((Date.parse(event.timestamp) - start) / duration); if (index < 0 || index >= buckets.length) continue;
    const bucket = buckets[index];
    if (event.verification !== 'verified') { bucket.reportedEvents++; continue; }
    if (event.classification === 'swap') { if (!swapHashes.has(event.txHash)) { bucket.verifiedSwaps++; swapHashes.add(event.txHash); } }
    else bucket.verifiedTransfers++;
    // USD is a reference price estimate, never executed sale proceeds. One transaction can move an asset more than once.
    if (event.classification === 'transfer' && event.usd !== null) bucket.verifiedTransferUsd = (bucket.verifiedTransferUsd || 0) + event.usd;
  }
  return buckets;
}


export function createLiveEngine(initialSnapshot: LiveSnapshot | null = null, initialStore: LiveStore | null = null) {
let store: LiveStore | null = initialStore;
let cached: LiveSnapshot | null = initialSnapshot;
let checkpoint: number | null = null;
const observed = new Map<string, LiveEvent>(), rejected = new Map<string, LiveEvent>(), proofs = new Map<string, { at: number; proof: ReceiptProof }>();
const extraWallets = new Set<string>();
function seedObserved() { for (const event of verifiedSeed as LiveEvent[]) { observed.set(event.id, event); if (event.from) extraWallets.add(event.from); if (event.to) extraWallets.add(event.to); } }
seedObserved();
function pruneEvents(map: Map<string, LiveEvent>, limit: number) { const retained = retainNewestEvents([...map.values()], limit); map.clear(); for (const event of retained) map.set(event.id, event); }
function rememberObserved(event: LiveEvent) { observed.set(event.id, event); if (observed.size > 1200) pruneEvents(observed, 1000); }
function rememberRejected(event: LiveEvent) { rejected.set(event.id, event); if (rejected.size > 120) pruneEvents(rejected, 100); }
let bitcoinCache: { at: number; value: Awaited<ReturnType<typeof bitcoinPanel>> } | null = null;
let hyperliquidCache: { at: number; value: HyperliquidPanel } | null = null;
let persistenceWarning: string | null = null;

function configureLiveStore(value: LiveStore) { if (store !== value) { store = value; cached = null; } }
function restoreLiveState(raw: unknown) {
  // Validate first, then replace the authoritative state. Never merge orphaned local proofs after a CAS conflict.
  const state = raw === null ? null : validatePersistentState(raw);
  observed.clear(); rejected.clear(); proofs.clear(); extraWallets.clear(); checkpoint = state?.checkpoint ?? null; seedObserved();
  if (!state) return;
  for (const event of state.events) rememberObserved(event);
  for (const event of state.rejectedEvents) rememberRejected(event);
  for (const address of state.trackedWallets) extraWallets.add(address);
  pruneEvents(observed, 1000); pruneEvents(rejected, 100);
}
function exportLiveState(): PersistedLiveState { return { version: 1, updatedAt: new Date().toISOString(), checkpoint, events: retainNewestEvents([...observed.values()].filter(e => e.verification === 'verified'), 1000), rejectedEvents: retainNewestEvents([...rejected.values()], 100), trackedWallets: [...extraWallets].slice(0, 100) }; }


async function hyperliquidPanel(): Promise<HyperliquidPanel> {
  if (hyperliquidCache && Date.now() - hyperliquidCache.at < 120_000) return hyperliquidCache.value;
  const source = 'https://api.hyperliquid.xyz/info';
  let panel: HyperliquidPanel;
  try {
    const result = list(await fetchJson(source, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }) }));
    const universe = list(record(result[0]).universe), contexts = list(result[1]);
    if (!universe.length || universe.length !== contexts.length) throw new Error('HYPERLIQUID_SCHEMA_INVALID');
    const watchedAssets = new Set([...seedReference().tokens.map(t => t.asset.toUpperCase()), 'BTC', 'ETH', 'HYPE', 'SOL']);
    const assets = universe.flatMap((value, index) => { const asset = text(record(value).name, 24), context = record(contexts[index]);
      if (!watchedAssets.has(asset.toUpperCase()) || !/^\d+(\.\d+)?$/.test(String(context.markPx))) return [];
      return [{ asset, markPrice: String(context.markPx), funding: /^-?\d+(\.\d+)?$/.test(String(context.funding)) ? String(context.funding) : null, openInterest: /^\d+(\.\d+)?$/.test(String(context.openInterest)) ? String(context.openInterest) : null }]; }).slice(0, 200);
    panel = { mode: 'live', observedAt: null, assets, wallets: [], verification: 'source-reported', warnings: ['MARKET_CONTEXT_ONLY_NO_INCIDENT_ACCOUNT_ESTABLISHED', 'HYPERLIQUID_RESPONSE_HAS_NO_OBSERVATION_TIMESTAMP'], source };
  } catch { panel = { mode: 'unavailable', observedAt: null, assets: [], wallets: [], verification: 'unverified', warnings: ['HYPERLIQUID_MARKET_CONTEXT_UNAVAILABLE', 'NO_INCIDENT_ACCOUNT_ESTABLISHED'], source }; }
  hyperliquidCache = { at: Date.now(), value: panel }; return panel;
}

function candidateHashes(events: LiveEvent[], now: number) {
  const unfinished = (event: LiveEvent) => { const value = proofs.get(event.txHash); return !value || (!value.proof.nativeComplete && now - value.at > 60_000); };
  const fresh = events.filter(unfinished);
  const candidates = [fresh.find(e => e.asset.toUpperCase() === 'ETH') || fresh[0],
    fresh.find(e => /sell|swap/i.test(e.sourceClassification || '') && e.tokenAddress && CANONICAL[e.tokenAddress]),
    // Two researched examples get receipt proof early. These are historical transactions, not simulated new trades.
    fresh.find(e => e.txHash === '0x03ff245f6f3404bc7f2966c1ee1964d9919537713d856c9207ea479e904ce080'),
    fresh.find(e => e.txHash === '0xd61937b3ee1f614b8948294191b249940ebc83779dc63abbd52ff7a22d9400ac')];
  return unique(candidates.filter((e): e is LiveEvent => Boolean(e)).map(e => e.txHash)).slice(0, 4);
}

async function refresh(): Promise<LiveSnapshot> {
  const started = Date.now(), fetchedAt = new Date().toISOString();
  const activeStore = store;
  let canPersist = false;
  if (activeStore) {
    try { const saved = await bounded(() => activeStore.load(), 1500, 'PERSISTENT_HISTORY_LOAD_TIMEOUT'); restoreLiveState(saved); canPersist = true; }
    catch (error) { persistenceWarning = error instanceof LivePersistenceError ? error.code : 'PERSISTENT_HISTORY_LOAD_UNAVAILABLE'; }
  }
  const rpc = createLiveRpc({ deadline: started + 21_000 });
  const [reference, head, btc, hl] = await Promise.all([
    measured('reference-feed', ['reported-history', 'reported-balances', 'reference-prices'], getReference),
    measured('ethereum-rpc', ['latest-chain-checkpoint'], () => latestBlock(rpc)),
    bitcoinCache && started - bitcoinCache.at < 60_000 ? Promise.resolve(bitcoinCache.value) : bitcoinPanel().then(value => { bitcoinCache = { at: Date.now(), value }; return value; }),
    hyperliquidPanel(),
  ]);
  const source = reference.value?.data || seedReference();
  const reconciliation: NonNullable<LiveSnapshot['reconciliation']> = { ethereumRanges: [], invalidatedFromBlock: null };
  const warnings = ['REFERENCE_PRICES_ARE_ESTIMATES_NOT_SALE_PROCEEDS', 'WALLET_ATTRIBUTION_SOURCE_REPORTED', 'LATEST_BLOCKS_CAN_REORGANIZE', 'NO_UNIQUE_STOLEN_FUND_ATTRIBUTION', 'UNRECOGNIZED_TOKEN_CONTRACTS_EXCLUDED_FROM_VALUATION', 'ON_DEMAND_REFRESH_NO_UNATTENDED_BACKGROUND_INDEXER'];
  const providers: ProviderStatus[] = [reference.provider, head.provider,
    { id: 'bitcoin-reference', state: btc.mode === 'snapshot' ? 'cached' : 'ok', checkedAt: btc.fetchedAt, latencyMs: 0, error: btc.mode === 'snapshot' ? 'BITCOIN_REFERENCE_SNAPSHOT' : null, covers: ['source-reported-bitcoin-routes'] },
    { id: 'hyperliquid-markets', state: hl.mode === 'unavailable' ? 'unavailable' : 'ok', checkedAt: fetchedAt, latencyMs: 0, error: hl.mode === 'unavailable' ? 'HYPERLIQUID_UNAVAILABLE' : null, covers: ['public-market-context-no-incident-account'] },
  ];
  if (reference.value && !reference.value.live) { reference.provider.state = 'cached'; warnings.push(reference.value.warning || 'SAVED_REFERENCE_SNAPSHOT'); }
  if (source.partial) warnings.push('REFERENCE_PROVIDER_REPORTS_PARTIAL_COVERAGE');
  if (persistenceWarning) warnings.push(persistenceWarning);
  const priorWallets = new Map((cached?.wallets || []).map(wallet => [wallet.address, wallet]));
  const wallets = structuredClone(source.wallets).map(wallet => mergeWallet(priorWallets.get(wallet.address), wallet, { checkedAt: fetchedAt, sourceFresh: Boolean(reference.value?.live) })), registry = tokenRegistry(source.tokens), block: LiveBlock | null = head.value;
  for (const wallet of wallets) extraWallets.add(wallet.address);
  for (const wallet of cached?.wallets || []) if (wallet.chain === 'ethereum') extraWallets.add(wallet.address);
  for (const address of [...extraWallets].slice(0, 100)) if (!wallets.some(w => w.address === address)) wallets.push(priorWallets.has(address) ? structuredClone(priorWallets.get(address)!) : { address, chain: 'ethereum', label: `Observed counterparty ${address.slice(0, 10)}`, attribution: 'observed-counterparty', holdings: [], totalUsd: null, verification: 'unverified', observedAt: null, explorerUrl: `https://etherscan.io/address/${address}` });
  const subjects = new Set(wallets.slice(0, 100).map(w => w.address));
  const prices = new Map(source.tokens.map(t => [t.tokenAddress, t.priceUsd]));
  let fromBlock: number | null = null, complete = false, nextFromBlock: number | null = checkpoint;
  if (block) {
    fromBlock = Math.max(0, block.number - 29);
    // Recheck recent receipts on every refresh; a cached receipt must not resurrect an orphaned log.
    for (const [hash, cachedProof] of proofs) if (cachedProof.proof.blockNumber >= fromBlock) proofs.delete(hash);
    const scan = await measured('ethereum-live-scan', ['all-tracked-wallet-known-token-outgoing-erc20', 'native-eth-traces'], () => scanEthereum(rpc, subjects, registry, prices, block, fromBlock!));
    providers.push(scan.provider);
    if (scan.value) {
      complete = scan.value.complete; warnings.push(...scan.value.warnings);
      reconciliation.ethereumRanges.push({ fromBlock, toBlock: block.number, tokenLogs: scan.value.logsComplete, nativeTraces: scan.value.nativeComplete });
      if (!complete) scan.provider.state = 'partial';
      if (scan.value.logsComplete) for (const [id, event] of observed) if (event.blockNumber !== null && event.blockNumber >= fromBlock && event.tokenAddress !== null) observed.delete(id);
      if (scan.value.nativeComplete) for (const [id, event] of observed) if (event.blockNumber !== null && event.blockNumber >= fromBlock && event.tokenAddress === null) observed.delete(id);
      for (const event of scan.value.events) if (event.verification === 'verified') rememberObserved(event);
    }
    if (checkpoint !== null && checkpoint < fromBlock - 1 && Date.now() - started < 12_000) {
      const end = Math.min(fromBlock - 1, checkpoint + 200);
      const catchupBlock = { ...block, number: end };
      try {
        const catchup = await scanEthereum(rpc, subjects, registry, prices, catchupBlock, Math.max(0, checkpoint - 11));
        reconciliation.ethereumRanges.push({ fromBlock: Math.max(0, checkpoint - 11), toBlock: end, tokenLogs: catchup.logsComplete, nativeTraces: catchup.nativeComplete });
        for (const event of catchup.events) if (event.verification === 'verified') rememberObserved(event);
        warnings.push(...catchup.warnings);
        if (catchup.complete) checkpoint = end;
      } catch (error) { warnings.push('HISTORY_CATCHUP_PARTIAL', errorCode(error)); }
    }
    if (checkpoint === null) { warnings.push('FIRST_SESSION_STARTS_WITH_RECENT_BLOCK_WINDOW'); if (complete) checkpoint = block.number; }
    else if (checkpoint >= fromBlock - 1 && complete) checkpoint = block.number;
    if (checkpoint !== null && checkpoint < fromBlock - 1) { warnings.push('HISTORY_CATCHUP_PENDING'); complete = false; }
    nextFromBlock = complete ? block.number + 1 : checkpoint === null ? fromBlock : checkpoint + 1;
    if (Date.now() - started < 16_000) try { warnings.push(...await refreshWalletBalances(rpc, wallets, block, registry)); } catch (error) { warnings.push('BALANCE_REFRESH_PARTIAL', errorCode(error)); }
    const independentCandidates = unique([...observed.values()].filter(e => e.blockNumber !== null && e.blockNumber >= fromBlock! && e.from && subjects.has(e.from) && !proofs.has(e.txHash)).map(e => e.txHash)).slice(0, 2);
    for (const hash of unique([...independentCandidates, ...candidateHashes(source.events, started)]).slice(0, 5)) {
      if (Date.now() - started > 19_000) { warnings.push('RECEIPT_VERIFICATION_BUDGET_PENDING'); break; }
      try {
        const proof = await proveEthereumTransaction(rpc, hash, registry, subjects, block.number, prices, true);
        boundedMapSet(proofs, hash, { at: Date.now(), proof }, 250);
        for (const event of proof.events) if (event.verification === 'verified') rememberObserved(event);
        warnings.push(...proof.warnings);
      } catch (error) { warnings.push('CANDIDATE_RECEIPT_UNAVAILABLE', errorCode(error)); }
    }
    const frontier = unique([...observed.values()].filter(e => e.verification === 'verified' && e.blockNumber !== null && e.blockNumber >= fromBlock! && e.from && subjects.has(e.from) && e.to && !subjects.has(e.to)).map(e => e.to!)).slice(0, 4);
    for (const address of frontier) {
      if (Date.now() - started > 21_000 || extraWallets.size >= 100) { warnings.push('DISCOVERED_COUNTERPARTY_WATCH_LIMIT'); break; }
      try {
        const code = await rpc<string>('eth_getCode', [address, hex(block.number)]);
        if (code === '0x') { extraWallets.add(address); wallets.push({ address, chain: 'ethereum', label: `Observed counterparty ${address.slice(0, 10)}`, attribution: 'observed-counterparty', holdings: [], totalUsd: null, verification: 'unverified', observedAt: block.timestamp, explorerUrl: `https://etherscan.io/address/${address}` }); }
      } catch { warnings.push('COUNTERPARTY_CODE_CHECK_PENDING'); }
    }
    try {
      const canonical = record(await rpc<unknown>('eth_getBlockByNumber', [hex(block.number), false]));
      if (canonical.hash !== block.hash) { complete = false; reconciliation.invalidatedFromBlock = fromBlock; reconciliation.ethereumRanges = []; warnings.push('CHAIN_REORGANIZATION_DETECTED_RETRY_REQUIRED');
        for (const [id, event] of observed) if (event.blockNumber !== null && event.blockNumber >= fromBlock) observed.delete(id);
        for (const [hash, proof] of proofs) if (proof.proof.blockNumber >= fromBlock) proofs.delete(hash);
        checkpoint = Math.min(checkpoint || block.number, fromBlock - 1); nextFromBlock = fromBlock;
        for (const wallet of wallets) for (const holding of wallet.holdings) if (holding.observedAt === block.timestamp) holding.verification = 'unverified';
      }
    } catch (error) { complete = false; warnings.push('CHECKPOINT_RECHECK_UNAVAILABLE', errorCode(error)); checkpoint = Math.min(checkpoint ?? block.number, fromBlock - 1); nextFromBlock = fromBlock; }
  } else warnings.push('INDEPENDENT_CHAIN_SCAN_UNAVAILABLE');
  pruneEvents(observed, 1000); pruneEvents(rejected, 100);
  const merged = new Map<string, LiveEvent>(observed);
  const observedByHash = new Map<string, LiveEvent[]>();
  for (const event of observed.values()) observedByHash.set(event.txHash, [...(observedByHash.get(event.txHash) || []), event]);
  for (const claim of source.events) {
    if ((observedByHash.get(claim.txHash) || []).some(e => e.verification === 'verified' && e.chain === claim.chain && e.tokenAddress === claim.tokenAddress && e.from === claim.from && (!claim.to || e.to === claim.to) && e.asset.toUpperCase() === claim.asset.toUpperCase() && Math.abs(Number(e.amount) - Number(claim.amount)) < Math.max(1e-9, Number(claim.amount) * 1e-10))) continue;
    const proof = proofs.get(claim.txHash)?.proof;
    const event = proof ? reconcileClaim(claim, proof) : claim;
    if (event.verification === 'rejected') { rememberRejected(event); continue; }
    if (!merged.has(event.id)) merged.set(event.id, event);
  }
  const allEvents = [...merged.values()].sort((a, b) => (Date.parse(b.timestamp || '') || 0) - (Date.parse(a.timestamp || '') || 0));
  const verified = allEvents.filter(e => e.verification === 'verified'), sourceEvents = allEvents.filter(e => e.verification !== 'verified').slice(0, 2000);
  const events = [...verified, ...sourceEvents].sort((a, b) => (Date.parse(b.timestamp || '') || 0) - (Date.parse(a.timestamp || '') || 0));
  const totals = reportedTokenTotals(source.tokens);
  pruneEvents(rejected, 100);
  const result: LiveSnapshot = {
    version: 1, reconciliation, id: `${block?.number || 'offline'}:${started}`, mode: block && complete ? 'live' : reference.value?.live || block ? 'degraded' : 'snapshot',
    fetchedAt, observedAt: block?.timestamp || null, refreshMs: REFRESH_MS, block, providers, wallets, tokens: source.tokens, events, rejectedEvents: [...rejected.values()],
    stats: { trackedWallets: wallets.length, trackedTokens: source.tokens.length, reportedHeldUsd: totals.held, reportedInitialUsd: totals.initial,
      verifiedEvents: verified.length, reportedEvents: sourceEvents.filter(e => e.verification === 'source-reported').length, rejectedEvents: rejected.size,
      latestEventAt: events.find(e => e.timestamp)?.timestamp || null, verifiedWalletBalances: wallets.filter(w => w.holdings.some(h => h.verification === 'verified')).length },
    activity: activityBuckets(events, started), secondary: { bitcoin: btc, hyperliquid: hl }, warnings: unique(warnings),
    cursor: { fromBlock, toBlock: block?.number || null, nextFromBlock, complete, overlapBlocks: 12, historyTruncated: source.historyTruncated || allEvents.length > events.length || observed.size >= 1000 },
  };
  if (activeStore && canPersist) try { await bounded(() => activeStore.save(exportLiveState()), 1500, 'PERSISTENT_HISTORY_SAVE_TIMEOUT'); }
  catch (error) { persistenceWarning = error instanceof LivePersistenceError ? error.code : 'PERSISTENT_HISTORY_SAVE_UNAVAILABLE'; result.warnings.push(persistenceWarning, 'PERSISTENT_STATE_RELOAD_REQUIRED'); }
  return mergeLiveSnapshots(cached, result);
}
async function getLiveSnapshot(): Promise<LiveSnapshot> {
  // This engine belongs to one request. There is deliberately no cross-request pending promise.
  const result = await refresh(); cached = result; return result;
}
return { getLiveSnapshot, restoreLiveState, exportLiveState, configureLiveStore };
}

// Compatibility helpers keep completed plain data only. Production creates a request-local engine below its route context.
let completedState: PersistedLiveState | null = null;
let completedSnapshot: LiveSnapshot | null = null;
let configuredStore: LiveStore | null = null;
export function configureLiveStore(store: LiveStore) { configuredStore = store; completedSnapshot = null; }
export function restoreLiveState(raw: unknown) { const engine = createLiveEngine(); engine.restoreLiveState(raw); completedState = engine.exportLiveState(); }
export function exportLiveState(): PersistedLiveState { return completedState || createLiveEngine().exportLiveState(); }
export async function getLiveSnapshot(): Promise<LiveSnapshot> {
  if (completedSnapshot && Date.now() - Date.parse(completedSnapshot.fetchedAt) < REFRESH_MS) return completedSnapshot;
  const engine = createLiveEngine(completedSnapshot, configuredStore);
  if (completedState) engine.restoreLiveState(completedState);
  const result = await engine.getLiveSnapshot(); completedState = engine.exportLiveState(); completedSnapshot = result; return result;
}
