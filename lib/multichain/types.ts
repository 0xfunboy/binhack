import type { Freshness, LiveEvent, LiveWallet, ProviderStatus } from '../live/types';
export type AdditionalChain = 'tron' | 'solana' | 'xrp';
export interface MultiChainOverview {
  freshness?: Freshness;
  mode: 'live' | 'degraded';
  fetchedAt: string;
  wallets: LiveWallet[];
  events: LiveEvent[];
  providers: ProviderStatus[];
  warnings: string[];
  attributionSource: { title: string; url: string; note: string };
}
