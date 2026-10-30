import type { Freshness, LiveEvent, LiveHolding, LiveWallet, WalletSnapshot } from '../live/types';
import type { MultiChainOverview } from './types';

const time = (value: string | null | undefined) => value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0;
const identity = (chain: string, address: string) => `${chain}:${chain === 'ethereum' ? address.toLowerCase() : address}`;
const asset = (holding: LiveHolding, chain: string) => holding.tokenAddress ? `token:${chain === 'ethereum' ? holding.tokenAddress.toLowerCase() : holding.tokenAddress}` : `native:${holding.asset}`;
const oldest = (values: (string | null | undefined)[]) => values.filter((value): value is string => !!value && time(value) > 0).sort((a, b) => time(a) - time(b))[0] || null;
const retained = (checkedAt: string, observedAt: string | null, reason: string, state: Freshness['state'] = 'retained'): Freshness => ({ state, checkedAt, observedAt, reason });

export function mergeKnownEvents(previous: LiveEvent[], next: LiveEvent[], preferPrevious = false): LiveEvent[] {
  const values = new Map<string, LiveEvent>();
  for (const event of preferPrevious ? [...next, ...previous] : [...previous, ...next]) values.set(`${event.chain}:${event.id}`, event);
  return [...values.values()].sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '') || a.id.localeCompare(b.id)).slice(0, 1500);
}

/** Explicit successful zero values win. Only absent/older observations are retained. */
export function mergeKnownWallet(previous: LiveWallet | undefined, next: LiveWallet, checkedAt: string): LiveWallet {
  if (previous && identity(previous.chain, previous.address) !== identity(next.chain, next.address)) previous = undefined;
  const holdings = new Map<string, LiveHolding>();
  for (const holding of previous?.holdings || []) holdings.set(asset(holding, next.chain), {
    ...holding, freshness: retained(checkedAt, holding.observedAt, 'BALANCE_REFRESH_UNAVAILABLE', holding.freshness?.state === 'baseline' ? 'baseline' : 'retained'),
  });
  for (const holding of next.holdings) {
    const old = holdings.get(asset(holding, next.chain));
    if (old && time(old.observedAt) > time(holding.observedAt)) continue;
    holdings.set(asset(holding, next.chain), { ...holding, freshness: holding.freshness || {
      state: 'fresh', checkedAt, observedAt: holding.observedAt, reason: null,
    } });
  }
  const values = [...holdings.values()], hasRetained = values.some(holding => holding.freshness?.state !== 'fresh');
  const observedAt = oldest(values.map(holding => holding.observedAt)) || next.observedAt || previous?.observedAt || null;
  return { ...next, holdings: values, observedAt,
    verification: values.length ? values.every(holding => holding.verification === 'verified') ? 'verified' : 'source-reported' : next.verification,
    totalUsd: values.some(holding => holding.usd !== null) ? values.reduce((sum, holding) => sum + (holding.usd || 0), 0) : null,
    freshness: values.length ? { state: hasRetained ? values.every(holding => holding.freshness?.state === 'baseline') ? 'baseline' : 'retained' : 'fresh', checkedAt, observedAt,
      reason: hasRetained ? 'ONE_OR_MORE_BALANCES_RETAINED' : null } : next.freshness || retained(checkedAt, observedAt, 'NO_BALANCE_OBSERVATION'),
  };
}

/** Client-safe and server-safe: a failed page cannot erase previously observed finalized events. */
export function mergeWalletSnapshots(previous: WalletSnapshot | null | undefined, next: WalletSnapshot): WalletSnapshot {
  if (previous && identity(previous.chain, previous.address) !== identity(next.chain, next.address)) previous = undefined;
  const wallet = mergeKnownWallet(previous?.wallet, next.wallet, next.fetchedAt);
  const events = mergeKnownEvents(previous?.events || [], next.events, next.freshness?.state === 'baseline');
  const incoming = new Set(next.events.map(event => `${event.chain}:${event.id}`));
  const carriedHistory = events.some(event => !incoming.has(`${event.chain}:${event.id}`));
  const degraded = next.mode !== 'live' || wallet.freshness?.state !== 'fresh';
  return { ...next, wallet, events, observedAt: wallet.observedAt,
    mode: degraded ? next.mode === 'snapshot' ? 'snapshot' : 'degraded' : 'live',
    freshness: { state: degraded ? wallet.freshness?.state === 'baseline' ? 'baseline' : 'retained' : 'fresh', checkedAt: next.fetchedAt, observedAt: wallet.observedAt,
      reason: degraded ? 'LATEST_READ_PARTIAL_KNOWN_OBSERVATIONS_RETAINED' : null },
    warnings: [...new Set([...next.warnings, ...(carriedHistory ? ['PREVIOUSLY_OBSERVED_HISTORY_RETAINED_NOT_A_NEW_EVENT'] : []), ...(wallet.freshness?.state !== 'fresh' ? ['LAST_KNOWN_BALANCE_WITH_ORIGINAL_OBSERVATION_TIME'] : [])])],
    frontier: events.filter(event => event.from === next.address && event.to && event.to !== next.address && event.verification === 'verified')
      .map(event => ({ address: event.to!, chain: event.chain, txHash: event.txHash, asset: event.asset, amount: event.amount, verification: event.verification })),
  };
}

export function mergeMultichainOverview(previous: MultiChainOverview | null | undefined, next: MultiChainOverview): MultiChainOverview {
  const old = new Map((previous?.wallets || []).map(wallet => [identity(wallet.chain, wallet.address), wallet]));
  const wallets = next.wallets.map(wallet => {
    const key = identity(wallet.chain, wallet.address), value = mergeKnownWallet(old.get(key), wallet, next.fetchedAt); old.delete(key); return value;
  });
  for (const wallet of old.values()) wallets.push(mergeKnownWallet(wallet, { ...wallet, holdings: [], observedAt: null }, next.fetchedAt));
  const events = mergeKnownEvents(previous?.events || [], next.events, next.freshness?.state === 'baseline');
  const hasRetained = wallets.some(wallet => wallet.freshness?.state !== 'fresh');
  return { ...next, wallets, events, mode: next.mode === 'live' && !hasRetained ? 'live' : 'degraded',
    freshness: { state: hasRetained ? wallets.every(wallet => wallet.freshness?.state === 'baseline') ? 'baseline' : 'retained' : next.freshness?.state || 'fresh',
      checkedAt: next.fetchedAt, observedAt: oldest(wallets.map(wallet => wallet.observedAt)), reason: hasRetained ? 'LAST_KNOWN_OBSERVATIONS_RETAINED' : next.freshness?.reason || null },
    warnings: [...new Set([...next.warnings, ...(hasRetained ? ['LAST_KNOWN_BALANCES_ARE_DATED_NOT_CURRENT_TOTALS'] : [])])],
  };
}
