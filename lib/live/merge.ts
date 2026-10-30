import type { Freshness, LiveEvent, LiveHolding, LiveSnapshot, LiveToken, LiveWallet, Reconciliation, TransactionSnapshot, WalletSnapshot } from './types';

const unique = <T>(values: T[]) => [...new Set(values)];
const timestamp = (value: string | null | undefined) => Date.parse(value || '') || 0;
const holdingKey = (value: { tokenAddress: string | null; asset: string }, chain = 'ethereum') => (chain === 'ethereum' ? value.tokenAddress?.toLowerCase() : value.tokenAddress) || `native:${value.asset.toUpperCase()}`;
const walletKey = (wallet: LiveWallet) => `${wallet.chain}:${wallet.chain === 'ethereum' ? wallet.address.toLowerCase() : wallet.address}`;
const eventTime = (event: LiveEvent) => timestamp(event.timestamp);
const success = (value: { providers: { id: string; state: string }[] }, provider: string) => value.providers.some(p => p.id === provider && p.state === 'ok');
export function retainedFreshness(observedAt: string | null, reason: string, checkedAt = new Date().toISOString()): Freshness { return { state: 'retained', checkedAt, observedAt, reason }; }
const fresh = (observedAt: string | null, checkedAt: string): Freshness => ({ state: 'fresh', observedAt, checkedAt, reason: null });

/** Quantity, raw units and verification travel together. A successful zero is a valid new observation. */
export function mergeWallet(previous: LiveWallet | undefined, next: LiveWallet, options: { checkedAt: string; sourceFresh: boolean; allowVerified?: boolean; incomingNewer?: boolean; preferSaved?: boolean; invalidatedFrom?: string | null } ): LiveWallet {
  if (!previous) {
    if (options.allowVerified !== false && !options.preferSaved) return next;
    const saved = structuredClone(next); saved.freshness = next.freshness?.state === 'baseline' ? next.freshness : retainedFreshness(next.observedAt, 'SAVED_WALLET_OBSERVATION', options.checkedAt);
    saved.holdings = saved.holdings.map(holding => ({ ...holding, freshness: holding.freshness?.state === 'baseline' ? holding.freshness : retainedFreshness(holding.observedAt, 'SAVED_BALANCE_OBSERVATION', options.checkedAt) })); return saved;
  }
  const retained = new Map(previous.holdings.map(value => [holdingKey(value, next.chain), value]));
  const holdings: LiveHolding[] = [];
  for (const candidate of next.holdings) {
    const key = holdingKey(candidate, next.chain), old = retained.get(key); retained.delete(key);
    const independentlyFresh = options.allowVerified !== false && candidate.verification === 'verified' && candidate.observedAt !== null && candidate.freshness?.state !== 'retained' && candidate.freshness?.state !== 'baseline' && (old?.verification !== 'verified' || timestamp(candidate.observedAt) >= timestamp(old?.observedAt));
    const reportedFresh = options.sourceFresh && candidate.verification === 'source-reported' && old?.verification !== 'verified';
    const retainedVerified = options.incomingNewer !== false && candidate.verification === 'verified' && candidate.observedAt !== null
      && (candidate.freshness?.state === 'retained' || candidate.freshness?.state === 'baseline' || options.allowVerified === false)
      && (!old || old.verification !== 'verified' || timestamp(candidate.observedAt) > timestamp(old.observedAt)
        || options.preferSaved === true && timestamp(candidate.observedAt) === timestamp(old.observedAt));
    const retainedReported = options.preferSaved === true && candidate.verification === 'source-reported' && old?.verification !== 'verified';
    const accept = !old || independentlyFresh || reportedFresh || retainedVerified || retainedReported;
    let holding = { ...(accept ? candidate : old!) };
    if (!accept) holding.freshness = retainedFreshness(holding.observedAt, 'BALANCE_REFRESH_UNAVAILABLE', options.checkedAt);
    else if (candidate.freshness?.state === 'baseline' || candidate.freshness?.state === 'retained' || options.allowVerified === false || retainedVerified || retainedReported) {
      holding.freshness = candidate.freshness && candidate.freshness.state !== 'fresh' ? candidate.freshness : retainedFreshness(candidate.observedAt, 'NEWER_SAVED_OBSERVATION_RETAINED', options.checkedAt);
      if (holding.priceUsd !== null) holding.priceFreshness = retainedFreshness(candidate.priceFreshness?.observedAt || candidate.observedAt, 'SAVED_PRICE_OBSERVATION', options.checkedAt);
    } else holding.freshness = fresh(holding.observedAt, options.checkedAt);
    // A missing quote must not erase a previously observed quote. Quantities still use the selected observation.
    if (holding.priceUsd === null && old?.priceUsd !== null && old?.priceUsd !== undefined) {
      holding.priceUsd = old.priceUsd; holding.priceOrigin = old.priceOrigin; holding.priceFreshness = retainedFreshness(old.observedAt, 'LAST_GOOD_PRICE_RETAINED', options.checkedAt);
      const value = Number(holding.amount) * old.priceUsd; holding.usd = Number.isFinite(value) ? value : null;
    }
    if (options.invalidatedFrom && timestamp(holding.observedAt) >= timestamp(options.invalidatedFrom)) {
      holding.verification = 'unverified'; holding.freshness = retainedFreshness(holding.observedAt, 'REORG_BALANCE_RECHECK_REQUIRED', options.checkedAt);
    }
    holdings.push(holding);
  }
  for (const old of retained.values()) {
    const value = { ...old, freshness: retainedFreshness(old.observedAt, 'BALANCE_FIELD_NOT_REFRESHED', options.checkedAt) };
    if (options.invalidatedFrom && timestamp(value.observedAt) >= timestamp(options.invalidatedFrom)) value.verification = 'unverified';
    holdings.push(value);
  }
  const stale = holdings.some(h => h.freshness?.state === 'retained' || h.freshness?.state === 'baseline') || next.freshness?.state === 'baseline' || options.allowVerified === false;
  const observedAt = timestamp(next.observedAt) >= timestamp(previous.observedAt) ? next.observedAt || previous.observedAt : previous.observedAt;
  return { ...previous, ...next, holdings, observedAt,
    totalUsd: holdings.some(h => h.usd !== null) ? holdings.reduce((sum, h) => sum + (h.usd ?? 0), 0) : null,
    verification: holdings.some(h => h.verification === 'verified') ? 'verified' : next.verification,
    freshness: stale ? retainedFreshness(observedAt, 'SOME_BALANCES_RETAINED', options.checkedAt) : fresh(observedAt, options.checkedAt) };
}
function replaced(event: LiveEvent, reconciliation?: Reconciliation) {
  if (event.chain !== 'ethereum' || event.blockNumber === null || event.verification !== 'verified' || !reconciliation) return false;
  if (reconciliation.invalidatedFromBlock !== null && event.blockNumber >= reconciliation.invalidatedFromBlock) return true;
  return reconciliation.ethereumRanges.some(range => event.blockNumber! >= range.fromBlock && event.blockNumber! <= range.toBlock && (event.tokenAddress === null ? range.nativeTraces : range.tokenLogs));
}
function matchesClaim(claim: LiveEvent, proof: LiveEvent) {
  return claim.chain === proof.chain && claim.txHash === proof.txHash && claim.tokenAddress === proof.tokenAddress && claim.from === proof.from && (!claim.to || claim.to === proof.to) && claim.asset.toUpperCase() === proof.asset.toUpperCase()
    && Math.abs(Number(claim.amount) - Number(proof.amount)) <= Math.max(1e-9, Math.abs(Number(claim.amount)) * 1e-10);
}
/** Historical rows are append-retained, except canonical replacement ranges and explicitly rejected claims. */
export function mergeEvents(previous: LiveEvent[], next: LiveEvent[], rejected: LiveEvent[] = [], reconciliation?: Reconciliation, limit = 3000): LiveEvent[] {
  const all = new Map<string, LiveEvent>();
  const key = (e: LiveEvent) => e.verification === 'verified' ? e.id : `${e.chain}:${e.txHash}:${e.from}:${e.to}:${e.tokenAddress}:${e.asset}:${e.amount}:${e.sourceClassification}`;
  for (const event of previous) if (!replaced(event, reconciliation)) all.set(key(event), event);
  for (const event of next) all.set(key(event), event);
  const byHash = new Map<string, LiveEvent[]>();
  for (const event of all.values()) if (event.verification === 'verified') byHash.set(event.txHash, [...(byHash.get(event.txHash) || []), event]);
  const rejectByHash = new Map<string, LiveEvent[]>();
  for (const event of rejected) rejectByHash.set(event.txHash, [...(rejectByHash.get(event.txHash) || []), event]);
  return [...all.values()].filter(e => e.verification === 'verified' || !(byHash.get(e.txHash) || []).some(p => matchesClaim(e, p)))
    .filter(e => e.verification === 'verified' || !(rejectByHash.get(e.txHash) || []).some(p => e.id === p.id || matchesClaim(e, p)))
    .sort((a, b) => eventTime(b) - eventTime(a) || (b.blockNumber ?? 0) - (a.blockNumber ?? 0)).slice(0, limit);
}
function mergeTokens(previous: LiveToken[], next: LiveToken[], sourceFresh: boolean, checkedAt: string, preferSaved = false): LiveToken[] {
  const map = new Map(previous.map(t => [`${t.chain}:${holdingKey(t, t.chain)}`, { ...t, freshness: retainedFreshness(t.observedAt, 'TOKEN_FIELD_NOT_REFRESHED', checkedAt) }]));
  for (const token of next) {
    const key = `${token.chain}:${holdingKey(token, token.chain)}`, old = map.get(key);
    if (!old || sourceFresh || preferSaved) map.set(key, { ...old, ...token,
      reportedInitialAmount: token.reportedInitialAmount ?? old?.reportedInitialAmount ?? null,
      reportedInitialUsd: token.reportedInitialUsd ?? old?.reportedInitialUsd ?? null,
      priceUsd: token.priceUsd ?? old?.priceUsd ?? null,
      heldUsd: token.heldUsd ?? (token.identity === 'canonical' && (token.priceUsd ?? old?.priceUsd) !== null && (token.priceUsd ?? old?.priceUsd) !== undefined ? Number(token.heldAmount) * (token.priceUsd ?? old!.priceUsd!) : null),
      marketCapUsd: token.marketCapUsd ?? old?.marketCapUsd ?? null, volume24hUsd: token.volume24hUsd ?? old?.volume24hUsd ?? null,
      freshness: sourceFresh ? fresh(token.observedAt, checkedAt) : retainedFreshness(token.observedAt, 'SAVED_REFERENCE_SNAPSHOT', checkedAt) });
  }
  return [...map.values()];
}
function activity(events: LiveEvent[], now: number): LiveSnapshot['activity'] {
  const duration = 15 * 60_000, start = Math.floor(now / duration) * duration - 23 * duration;
  const buckets = Array.from({ length: 24 }, (_, index) => ({ start: new Date(start + index * duration).toISOString(), end: new Date(start + (index + 1) * duration).toISOString(), verifiedTransfers: 0, verifiedSwaps: 0, reportedEvents: 0, verifiedTransferUsd: null as number | null }));
  const swaps = new Set<string>();
  for (const event of events) {
    if (!event.timestamp || event.verification === 'rejected') continue;
    const index = Math.floor((timestamp(event.timestamp) - start) / duration); if (index < 0 || index >= buckets.length) continue;
    const bucket = buckets[index];
    if (event.verification !== 'verified') { bucket.reportedEvents++; continue; }
    if (event.classification === 'swap') { if (!swaps.has(event.txHash)) { bucket.verifiedSwaps++; swaps.add(event.txHash); } }
    else { bucket.verifiedTransfers++; if (event.usd !== null && event.classification === 'transfer') bucket.verifiedTransferUsd = (bucket.verifiedTransferUsd ?? 0) + event.usd; }
  }
  return buckets;
}
export function asRetainedLiveSnapshot(snapshot: LiveSnapshot, reason = 'DURABLE_LAST_GOOD_SNAPSHOT'): LiveSnapshot {
  const value = structuredClone(snapshot);
  const markWallet = (wallet: LiveWallet) => { wallet.freshness = retainedFreshness(wallet.observedAt, reason, value.fetchedAt); for (const holding of wallet.holdings) { holding.freshness = retainedFreshness(holding.observedAt, reason, value.fetchedAt); if (holding.priceUsd !== null) holding.priceFreshness = retainedFreshness(holding.priceFreshness?.observedAt || holding.observedAt, reason, value.fetchedAt); } };
  value.mode = 'snapshot'; value.freshness = retainedFreshness(value.observedAt, reason, value.fetchedAt);
  value.providers = value.providers.map(provider => ({ ...provider, state: 'cached' })); value.wallets.forEach(markWallet);
  value.tokens = value.tokens.map(token => ({ ...token, freshness: retainedFreshness(token.observedAt, reason, value.fetchedAt) }));
  if (value.secondary.bitcoin) { value.secondary.bitcoin.mode = 'snapshot'; value.secondary.bitcoin.wallets.forEach(markWallet); }
  if (value.secondary.hyperliquid && value.secondary.hyperliquid.mode !== 'unavailable') value.secondary.hyperliquid.mode = 'reported';
  value.warnings = unique([...value.warnings, reason]); return value;
}
export function mergeLiveSnapshots(previous: LiveSnapshot | null, next: LiveSnapshot): LiveSnapshot {
  if (!previous) return next;
  const checkedAt = next.freshness?.checkedAt || next.fetchedAt;
  const incomingNewer = timestamp(next.fetchedAt) >= timestamp(previous.fetchedAt);
  const sourceFresh = incomingNewer && success(next, 'reference-feed') && next.mode !== 'snapshot' && next.freshness?.state !== 'baseline';
  const allowVerified = incomingNewer && next.mode !== 'snapshot' && next.freshness?.state !== 'baseline';
  const preferSaved = timestamp(next.fetchedAt) > timestamp(previous.fetchedAt) && (next.freshness?.state === 'retained' || next.freshness?.state === 'baseline') && (next.mode === 'snapshot' || next.providers.every(p => p.state === 'cached'));
  const previousWallets = new Map(previous.wallets.map(w => [walletKey(w), w]));
  const invalidatedFrom = next.reconciliation?.invalidatedFromBlock === null || next.reconciliation?.invalidatedFromBlock === undefined ? null : previous.events.filter(e => e.blockNumber !== null && e.blockNumber >= next.reconciliation!.invalidatedFromBlock!).map(e => e.timestamp).filter((x): x is string => Boolean(x)).sort()[0] || previous.block?.timestamp || null;
  const wallets = next.wallets.map(wallet => { const old = previousWallets.get(walletKey(wallet)); previousWallets.delete(walletKey(wallet)); return mergeWallet(old, wallet, { checkedAt, sourceFresh, allowVerified, incomingNewer, preferSaved, invalidatedFrom }); });
  for (const wallet of previousWallets.values()) wallets.push(mergeWallet(wallet, { ...wallet, holdings: [] }, { checkedAt, sourceFresh: false, allowVerified: false, invalidatedFrom }));
  const tokens = mergeTokens(previous.tokens, next.tokens, sourceFresh, checkedAt, preferSaved);
  const rejectedEvents = [...new Map([...previous.rejectedEvents, ...next.rejectedEvents].map(e => [e.id, e])).values()].slice(-100);
  const events = incomingNewer ? mergeEvents(previous.events, next.events, rejectedEvents, next.reconciliation) : mergeEvents(next.events, previous.events, rejectedEvents, previous.reconciliation);
  const btcSaved = preferSaved && Boolean(next.secondary.bitcoin);
  const btcFresh = incomingNewer && success(next, 'bitcoin-reference') && next.secondary.bitcoin?.mode !== 'snapshot';
  let bitcoin = btcFresh || btcSaved || !previous.secondary.bitcoin ? next.secondary.bitcoin : { ...previous.secondary.bitcoin, mode: 'snapshot' as const, warnings: unique([...previous.secondary.bitcoin.warnings, ...(next.secondary.bitcoin?.warnings || []), 'LAST_GOOD_BITCOIN_REFERENCE_RETAINED']) };
  if ((btcFresh || btcSaved) && bitcoin && previous.secondary.bitcoin) {
    const oldWallets = new Map(previous.secondary.bitcoin.wallets.map(w => [walletKey(w), w]));
    const currentWallets = bitcoin.wallets.map(w => { const old = oldWallets.get(walletKey(w)); oldWallets.delete(walletKey(w)); return mergeWallet(old, w, { checkedAt, sourceFresh: btcFresh, allowVerified: btcFresh, incomingNewer, preferSaved: btcSaved }); });
    for (const w of oldWallets.values()) currentWallets.push(mergeWallet(w, { ...w, holdings: [] }, { checkedAt, sourceFresh: false }));
    bitcoin = { ...bitcoin, wallets: currentWallets, events: mergeEvents(previous.secondary.bitcoin.events, bitcoin.events, [], undefined, 1000),
      root: bitcoin.root || previous.secondary.bitcoin.root, victim: bitcoin.victim || previous.secondary.bitcoin.victim,
      reportedInitialBtc: bitcoin.reportedInitialBtc ?? previous.secondary.bitcoin.reportedInitialBtc,
      reportedHeldBtc: currentWallets.reduce((n, w) => n + Number(w.holdings.find(h => h.asset === 'BTC')?.amount || 0), 0),
      priceUsd: bitcoin.priceUsd ?? previous.secondary.bitcoin.priceUsd,
      ...(btcSaved && !btcFresh ? { mode: 'snapshot' as const, warnings: unique([...bitcoin.warnings, 'NEWER_SAVED_BITCOIN_REFERENCE_RETAINED']) } : {}) };
  }
  if (btcSaved && !btcFresh && bitcoin) bitcoin = { ...bitcoin, mode: 'snapshot' };
  const hlSaved = preferSaved && Boolean(next.secondary.hyperliquid?.assets.length);
  const hlFresh = incomingNewer && success(next, 'hyperliquid-markets') && next.secondary.hyperliquid?.mode !== 'unavailable';
  let hyperliquid = hlFresh || hlSaved || !previous.secondary.hyperliquid ? next.secondary.hyperliquid : { ...previous.secondary.hyperliquid, mode: 'reported' as const, warnings: unique([...previous.secondary.hyperliquid.warnings, ...(next.secondary.hyperliquid?.warnings || []), 'LAST_GOOD_MARKET_QUOTES_RETAINED']) };
  if ((hlFresh || hlSaved) && hyperliquid && previous.secondary.hyperliquid) hyperliquid = { ...hyperliquid, assets: [...new Map([...previous.secondary.hyperliquid.assets, ...hyperliquid.assets].map(asset => [asset.asset, asset])).values()], ...(hlSaved && !hlFresh ? { mode: 'reported' as const, warnings: unique([...hyperliquid.warnings, 'NEWER_SAVED_MARKET_QUOTES_RETAINED']) } : {}) };
  if (hlSaved && !hlFresh && hyperliquid) hyperliquid = { ...hyperliquid, mode: 'reported' };
  const block = incomingNewer ? next.block || previous.block : previous.block || next.block;
  const retainedFields = wallets.some(w => w.freshness?.state === 'retained' || w.freshness?.state === 'baseline') || !sourceFresh || !next.block;
  return { ...next, id: incomingNewer ? next.id : previous.id, fetchedAt: incomingNewer ? next.fetchedAt : previous.fetchedAt, block, observedAt: incomingNewer ? next.observedAt || previous.observedAt : previous.observedAt || next.observedAt, wallets, tokens, events, rejectedEvents, activity: activity(events, timestamp(incomingNewer ? next.fetchedAt : previous.fetchedAt) || Date.now()), secondary: { bitcoin, hyperliquid },
    mode: retainedFields && next.mode === 'live' ? 'degraded' : next.mode,
    freshness: retainedFields ? retainedFreshness(next.observedAt || previous.observedAt, 'SOME_FIELDS_LAST_GOOD', checkedAt) : fresh(next.observedAt, checkedAt),
    warnings: unique([...next.warnings, ...(retainedFields ? ['LAST_GOOD_FIELDS_RETAINED_WITH_ORIGINAL_OBSERVATION_TIMES'] : []), ...(wallets.some(w => w.holdings.some(h => h.priceFreshness?.state === 'retained')) ? ['LAST_GOOD_PRICE_QUOTES_RETAINED'] : [])]),
    stats: { ...next.stats, trackedWallets: wallets.length, trackedTokens: tokens.length,
      reportedHeldUsd: tokens.some(t => t.heldUsd !== null) ? tokens.reduce((n, t) => n + (t.heldUsd ?? 0), 0) : null,
      reportedInitialUsd: tokens.some(t => t.reportedInitialUsd !== null) ? tokens.reduce((n, t) => n + (t.reportedInitialUsd ?? 0), 0) : null,
      verifiedEvents: events.filter(e => e.verification === 'verified').length, reportedEvents: events.filter(e => e.verification === 'source-reported').length,
      rejectedEvents: rejectedEvents.length, latestEventAt: events.find(e => e.timestamp)?.timestamp || null, verifiedWalletBalances: wallets.filter(w => w.holdings.some(h => h.verification === 'verified')).length },
    cursor: { ...next.cursor, historyTruncated: next.cursor.historyTruncated || events.length >= 3000 } };
}
export function mergeWalletSnapshots(previous: WalletSnapshot | null, next: WalletSnapshot): WalletSnapshot {
  if (!previous || previous.chain !== next.chain || (previous.chain === 'ethereum' ? previous.address.toLowerCase() : previous.address) !== (next.chain === 'ethereum' ? next.address.toLowerCase() : next.address)) return next;
  const incomingNewer = timestamp(next.fetchedAt) >= timestamp(previous.fetchedAt);
  const sourceFresh = incomingNewer && next.mode !== 'snapshot' && next.providers.some(p => p.state === 'ok' && /balances|mempool/.test(p.id));
  const wallet = mergeWallet(previous.wallet, next.wallet, { checkedAt: next.fetchedAt, sourceFresh, allowVerified: incomingNewer && next.mode !== 'snapshot' && next.freshness?.state !== 'baseline', incomingNewer, preferSaved: timestamp(next.fetchedAt) > timestamp(previous.fetchedAt) && (next.freshness?.state === 'retained' || next.freshness?.state === 'baseline') });
  const events = mergeEvents(previous.events, next.events, [], undefined, 600);
  const retained = wallet.freshness?.state === 'retained' || wallet.freshness?.state === 'baseline' || next.providers.some(p => p.state === 'unavailable');
  return { ...next, wallet, events, block: next.block || previous.block, observedAt: next.observedAt || previous.observedAt,
    frontier: [...new Map([...previous.frontier, ...next.frontier].map(e => [`${e.chain}:${e.address}:${e.txHash}:${e.asset}:${e.amount}`, e])).values()].slice(-150),
    freshness: retained ? retainedFreshness(next.observedAt || previous.observedAt, 'SOME_WALLET_FIELDS_LAST_GOOD', next.fetchedAt) : fresh(next.observedAt, next.fetchedAt),
    warnings: unique([...next.warnings, ...(retained ? ['LAST_GOOD_WALLET_DATA_RETAINED'] : [])]) };
}
export function mergeTransactionSnapshots(previous: TransactionSnapshot | null, next: TransactionSnapshot): TransactionSnapshot {
  if (!previous || previous.chain !== next.chain || previous.txHash !== next.txHash) return next;
  if (next.verification === 'verified') {
    if (!next.coverage || next.coverage.nativeTraces) return next;
    const retainedNative = previous.events.filter(event => event.tokenAddress === null && event.verification === 'verified' && (!event.blockHash || !next.coverage?.blockHash || event.blockHash === next.coverage.blockHash))
      .map(event => ({ ...event, warnings: unique([...event.warnings, 'NATIVE_PROOF_LAST_GOOD_RETAINED']) }));
    return { ...next, events: mergeEvents(retainedNative, next.events, next.rejectedEvents),
      ...(retainedNative.length ? { freshness: retainedFreshness(previous.observedAt, 'NATIVE_TRACE_REFRESH_PARTIAL', next.fetchedAt), warnings: unique([...next.warnings, 'NATIVE_PROOF_LAST_GOOD_RETAINED']) } : {}) };
  }
  return { ...next, events: previous.events, rejectedEvents: unique([...previous.rejectedEvents, ...next.rejectedEvents]), observedAt: previous.observedAt, verification: previous.verification,
    freshness: retainedFreshness(previous.observedAt, 'TRANSACTION_REFRESH_UNAVAILABLE', next.fetchedAt), warnings: unique([...next.warnings, 'LAST_GOOD_TRANSACTION_PROOF_RETAINED']) };
}
