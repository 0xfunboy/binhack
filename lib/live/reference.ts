import seed from './reference-seed.json';
import { isAddress, isHash } from '../chain/codec';
import { BORROWER } from '../chain/config';
import { CANONICAL } from './registry';
import { amount, fetchJson, iso, list, nonnegative, record, text } from './utils';
import type { LiveEvent, LiveHolding, LiveToken, LiveWallet } from './types';

export const REFERENCE_URL = 'https://binance-hack-watch.vercel.app/api/data';
export interface ReferenceData { tokens: LiveToken[]; wallets: LiveWallet[]; events: LiveEvent[]; partial: number | null; upstreamClock: string; historyTruncated: boolean }
export function normalizeReference(raw: unknown): ReferenceData {
  const data = record(raw);
  const tokens: LiveToken[] = list(data.stack).slice(0, 150).flatMap(value => {
    const row = record(value); const address = row.addr === 'eth' ? null : isAddress(row.addr) ? row.addr.toLowerCase() : undefined;
    const held = amount(row.held); if (address === undefined || held === null) return [];
    const canonical = address ? CANONICAL[address] : { symbol: 'ETH', decimals: 18 };
    const dec = Number(row.dec);
    return [{ asset: canonical?.symbol || text(row.sym, 20), tokenAddress: address, decimals: canonical?.decimals ?? (Number.isInteger(dec) && dec >= 0 && dec <= 36 ? dec : null), chain: 'ethereum',
      heldAmount: held, heldUsd: canonical ? nonnegative(row.held_usd) : null, priceUsd: canonical ? nonnegative(row.price) : null, reportedInitialAmount: amount(row.stolen), reportedInitialUsd: nonnegative(row.usd),
      verification: 'source-reported', identity: canonical ? 'canonical' : 'source-reported', priceOrigin: REFERENCE_URL, observedAt: null,
      marketCapUsd: canonical ? nonnegative(row.mcap) : null, volume24hUsd: canonical ? nonnegative(row.vol24) : null }];
  });
  const byAddress = new Map(tokens.map(token => [token.tokenAddress, token]));
  const bySymbol = new Map(tokens.map(token => [token.asset.toUpperCase(), token]));
  const rawBalances = record(data.raw_bal);
  const wallets: LiveWallet[] = list(data.wallets).slice(0, 100).flatMap(value => {
    const row = record(value); if (!isAddress(row.a)) return [];
    const address = row.a.toLowerCase(); const native = amount(row.eth); const nativeToken = byAddress.get(null);
    const holdings: LiveHolding[] = native === null ? [] : [{ asset: 'ETH', tokenAddress: null, amount: native, rawAmount: null, decimals: 18, priceUsd: nativeToken?.priceUsd ?? null,
      usd: nativeToken?.priceUsd === undefined || nativeToken?.priceUsd === null ? null : Number(native) * nativeToken.priceUsd,
      verification: 'source-reported', priceOrigin: REFERENCE_URL, observedAt: null }];
    const balances = list(rawBalances[address]);
    for (const [contract, balance] of Object.entries(record(balances[2])).slice(0, 100)) {
      const token = byAddress.get(contract.toLowerCase()); const quantity = amount(balance);
      if (!isAddress(contract) || !token || quantity === null) continue;
      holdings.push({ asset: token.asset, tokenAddress: contract.toLowerCase(), amount: quantity, rawAmount: null, decimals: token.decimals,
        usd: token.priceUsd === null ? null : Number(quantity) * token.priceUsd, priceUsd: token.priceUsd, verification: 'source-reported', priceOrigin: REFERENCE_URL, observedAt: null });
    }
    return [{ address, chain: 'ethereum', label: text(row.label, 60) || address.slice(0, 10), attribution: 'source-reported', holdings,
      totalUsd: holdings.some(h => h.usd !== null) ? holdings.reduce((sum, h) => sum + (h.usd || 0), 0) : null,
      verification: 'source-reported', observedAt: null, explorerUrl: `https://etherscan.io/address/${address}` }];
  });
  if (!wallets.some(w => w.address === BORROWER)) wallets.push({ address: BORROWER, chain: 'ethereum', label: 'Aave borrower', attribution: 'case-evidence', holdings: [], totalUsd: null, verification: 'unverified', observedAt: null, explorerUrl: `https://etherscan.io/address/${BORROWER}` });
  const events: LiveEvent[] = list(data.history).slice(0, 3000).flatMap((value, index) => {
    const row = record(value); if (!isHash(row.hash) || !isAddress(row.wa) || amount(row.amt) === null) return [];
    const token = bySymbol.get(text(row.sym, 20).toUpperCase());
    return [{ id: `reference:${row.hash.toLowerCase()}:${row.wa.toLowerCase()}:${index}`, chain: 'ethereum', txHash: row.hash.toLowerCase(), blockNumber: null, blockHash: null,
      timestamp: iso(row.ts), logIndex: null, from: row.wa.toLowerCase(), to: isAddress(row.to) ? row.to.toLowerCase() : null, wallet: row.wa.toLowerCase(),
      asset: text(row.sym, 20), tokenAddress: token?.tokenAddress || null, decimals: token?.decimals ?? null, amount: amount(row.amt)!, rawAmount: null, usd: nonnegative(row.usd),
      classification: 'unknown', sourceClassification: text(row.kind, 80), verification: 'source-reported', evidence: ['reference-feed'], source: REFERENCE_URL,
      explorerUrl: `https://etherscan.io/tx/${row.hash.toLowerCase()}`, confirmations: null,
      warnings: ['REFERENCE_CLASSIFICATION_UNVERIFIED', 'SOURCE_AMOUNT_NOT_EXACT_INTEGER', 'TOKEN_IDENTITY_REQUIRES_RECEIPT'] }];
  });
  if (!tokens.length || !wallets.length) throw new Error('REFERENCE_SCHEMA_INVALID');
  return { tokens, wallets, events, partial: nonnegative(data.partial), upstreamClock: text(data.updated, 40), historyTruncated: list(data.history).length > 3000 };
}
export async function getReference() {
  try { return { data: normalizeReference(await fetchJson(REFERENCE_URL)), live: true, capturedAt: null as string | null, warning: null as string | null }; }
  catch { return { data: normalizeReference(seed.data), live: false, capturedAt: seed.capturedAt, warning: 'REFERENCE_UNAVAILABLE_SAVED_SNAPSHOT' }; }
}
export function seedReference() { return normalizeReference(seed.data); }
