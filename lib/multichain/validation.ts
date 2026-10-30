import type { LiveEvent, LiveHolding, WalletSnapshot } from '../live/types';
import { array, explorer, integer, isSignature, isSolanaAddress, isXrpAddress, rawInteger, record, units } from './common';
import type { AdditionalChain } from './types';

const native = { tron: { symbol: 'TRX', decimals: 6 }, solana: { symbol: 'SOL', decimals: 9 }, xrp: { symbol: 'XRP', decimals: 6 } };
const tokens: Record<string, { symbol: string; decimals: number }> = {
  TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: { symbol: 'USDT', decimals: 6 },
  TXJgMdjVX5dKiQaUi9QobwNxtSQaFqccvd: { symbol: 'jUSDT', decimals: 8 },
};
const sources = new Set(['https://api.trongrid.io', 'https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com', 'https://xrplcluster.com', 'https://s1.ripple.com:51234/', 'https://s2.ripple.com:51234/', 'configured-solana-rpc']);
const validDate = (value: unknown): value is string => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.now() + 60_000;
const addressValid = (chain: AdditionalChain, address: unknown): address is string => chain === 'solana' ? isSolanaAddress(address) : chain === 'xrp' ? isXrpAddress(address) : typeof address === 'string' && /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address);
const invalid = (): never => { throw new Error('STORED_MULTICHAIN_OBSERVATION_INVALID'); };
const texts = (value: unknown, limit = 50) => Array.isArray(value) && value.length <= limit && value.every(v => typeof v === 'string' && v.length <= 1000) ? value as string[] : invalid();
function amountIdentity(chain: AdditionalChain, value: Record<string, unknown>) {
  const identity = value.tokenAddress === null ? native[chain] : chain === 'tron' && typeof value.tokenAddress === 'string' ? tokens[value.tokenAddress] : null;
  const raw = rawInteger(value.rawAmount);
  if (!identity || value.asset !== identity.symbol || value.decimals !== identity.decimals || raw === null || value.amount !== units(raw, identity.decimals)) return invalid();
  return { identity, raw };
}

/** Restored observations are data, never executable provider configuration. */
export function validateWalletObservation(input: unknown, chain: AdditionalChain, address: string): WalletSnapshot {
  const value = record(input), wallet = record(value.wallet), checkedAt = value.fetchedAt;
  if (value.chain !== chain || value.address !== address || wallet.chain !== chain || wallet.address !== address || !addressValid(chain, address) || !validDate(checkedAt)
    || !Array.isArray(wallet.holdings) || wallet.holdings.length > 10 || !Array.isArray(value.events) || value.events.length > 1500) return invalid();
  const holdings: LiveHolding[] = wallet.holdings.map(rawValue => {
    const h = record(rawValue), { identity, raw } = amountIdentity(chain, h);
    if (!validDate(h.observedAt) || h.verification !== 'verified') return invalid();
    return { asset: identity.symbol, decimals: identity.decimals, tokenAddress: h.tokenAddress as string | null, rawAmount: raw, amount: units(raw, identity.decimals),
      usd: null, priceUsd: null, priceOrigin: null, verification: 'verified', observedAt: h.observedAt,
      freshness: { state: 'retained', checkedAt, observedAt: h.observedAt, reason: 'DURABLE_LAST_KNOWN_OBSERVATION' } };
  });
  const events: LiveEvent[] = value.events.map(rawValue => {
    const event = record(rawValue), { identity, raw } = amountIdentity(chain, event);
    const hash = event.txHash;
    if (event.chain !== chain || event.verification !== 'verified' || event.classification !== 'transfer' || typeof event.id !== 'string' || event.id.length > 240
      || typeof hash !== 'string' || (chain === 'solana' ? !isSignature(hash) : !/^[a-fA-F0-9]{64}$/.test(hash))
      || !event.id.startsWith(`${chain}:${hash}:`) || !addressValid(chain, event.from) || !addressValid(chain, event.to)
      || (event.from !== address && event.to !== address) || event.timestamp !== null && !validDate(event.timestamp)
      || integer(event.blockNumber) === null || integer(event.logIndex) === null || typeof event.source !== 'string' || !sources.has(event.source)) return invalid();
    return { id: event.id, chain, txHash: hash, from: event.from, to: event.to, wallet: address,
      asset: identity.symbol, decimals: identity.decimals, tokenAddress: event.tokenAddress as string | null, rawAmount: raw, amount: units(raw, identity.decimals), usd: null,
      classification: 'transfer', sourceClassification: null, verification: 'verified', blockNumber: Number(event.blockNumber), blockHash: null,
      timestamp: event.timestamp as string | null, logIndex: Number(event.logIndex), confirmations: null, evidence: texts(event.evidence), warnings: texts(event.warnings), source: event.source,
      explorerUrl: explorer(chain, hash, true) };
  });
  const observedAt = holdings.map(h => h.observedAt!).sort()[0] || null;
  const cursor = record(value.cursor);
  if (cursor.next !== null && (typeof cursor.next !== 'string' || cursor.next.length > 1800) || typeof cursor.complete !== 'boolean') return invalid();
  const attribution = ['source-reported', 'user-requested', 'case-evidence', 'observed-counterparty'].includes(String(wallet.attribution)) ? wallet.attribution as WalletSnapshot['wallet']['attribution'] : 'user-requested';
  return { mode: 'snapshot', chain, address, fetchedAt: checkedAt, observedAt, block: null,
    wallet: { address, chain, label: typeof wallet.label === 'string' ? wallet.label.slice(0, 120) : address, attribution, holdings, totalUsd: null,
      verification: holdings.length ? 'verified' : 'unverified', observedAt, explorerUrl: explorer(chain, address),
      freshness: { state: 'retained', checkedAt, observedAt, reason: 'DURABLE_LAST_KNOWN_OBSERVATION' } },
    events, frontier: events.filter(event => event.from === address && event.to !== address).map(event => ({ address: event.to!, chain, txHash: event.txHash, asset: event.asset, amount: event.amount, verification: event.verification })),
    providers: array(value.providers).slice(0, 20).map(rawProvider => { const provider = record(rawProvider); return {
      id: String(provider.id || 'saved-provider').slice(0, 100), state: 'cached', checkedAt: validDate(provider.checkedAt) ? provider.checkedAt : checkedAt,
      latencyMs: 0, error: 'DURABLE_LAST_KNOWN_OBSERVATION', covers: texts(provider.covers, 30),
    }; }), warnings: [...texts(value.warnings, 100), 'DURABLE_LAST_KNOWN_OBSERVATION'],
    cursor: { next: cursor.next as string | null, complete: false, fromBlock: null, toBlock: null },
    freshness: { state: 'retained', checkedAt, observedAt, reason: 'DURABLE_LAST_KNOWN_OBSERVATION' },
  };
}
