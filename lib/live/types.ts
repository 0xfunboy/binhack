/** Values from a reference feed are never silently promoted to onchain evidence. */
export type LiveChain = 'ethereum' | 'bitcoin' | 'hyperliquid' | 'tron' | 'solana' | 'xrp';
export type Verification = 'verified' | 'source-reported' | 'unverified' | 'rejected';
export type LiveMode = 'live' | 'degraded' | 'snapshot';
export interface Freshness { state: 'fresh' | 'retained' | 'baseline'; checkedAt: string; observedAt: string | null; reason: string | null }
export interface Reconciliation { ethereumRanges: { fromBlock: number; toBlock: number; tokenLogs: boolean; nativeTraces: boolean }[]; invalidatedFromBlock: number | null }
export interface ProviderStatus {
  id: string; state: 'ok' | 'partial' | 'unavailable' | 'cached';
  checkedAt: string; latencyMs: number; error: string | null; covers: string[];
}
export interface LiveBlock {
  number: number; hash: string; timestamp: string; finality: 'latest' | 'finalized';
}
export interface LiveEvent {
  id: string; chain: LiveChain; txHash: string; blockNumber: number | null;
  blockHash: string | null; timestamp: string | null; logIndex: number | null;
  from: string | null; to: string | null; wallet: string | null;
  asset: string; tokenAddress: string | null; decimals: number | null;
  amount: string; rawAmount: string | null; usd: number | null;
  classification: 'transfer' | 'swap' | 'bridge' | 'exchange-deposit' | 'unknown';
  sourceClassification: string | null; verification: Verification;
  evidence: string[]; source: string; explorerUrl: string;
  confirmations: number | null; warnings: string[];
  /** A transaction-level swap may have multiple transfers. Never add their USD as separate sales. */
  swap?: { inputAsset: string; inputAmount: string; inputUsd?: number | null; priceOrigin?: string | null; outputAsset: string; outputAmount: string; venue: string; evidence: string };
}
export interface LiveHolding {
  freshness?: Freshness;
  priceFreshness?: Freshness;
  asset: string; tokenAddress: string | null; amount: string; rawAmount: string | null;
  decimals: number | null; usd: number | null; priceUsd: number | null;
  verification: Verification; priceOrigin: string | null; observedAt: string | null;
}
export interface LiveWallet {
  freshness?: Freshness;
  address: string; chain: LiveChain; label: string; attribution: 'source-reported' | 'case-evidence' | 'user-requested' | 'observed-counterparty';
  holdings: LiveHolding[]; totalUsd: number | null; verification: Verification;
  observedAt: string | null; explorerUrl: string;
}
export interface LiveToken {
  freshness?: Freshness;
  asset: string; tokenAddress: string | null; decimals: number | null; chain: LiveChain;
  heldAmount: string; heldUsd: number | null; priceUsd: number | null;
  reportedInitialAmount: string | null; reportedInitialUsd: number | null;
  verification: Verification; identity: 'canonical' | 'source-reported';
  priceOrigin: string | null; observedAt: string | null;
  marketCapUsd?: number | null; volume24hUsd?: number | null;
}
export interface LiveActivityBucket {
  start: string; end: string; verifiedTransfers: number; verifiedSwaps: number;
  reportedEvents: number; verifiedTransferUsd: number | null;
}
export interface BitcoinPanel {
  mode: LiveMode; root: string | null; victim: string | null;
  reportedInitialBtc: number | null; reportedHeldBtc: number | null; priceUsd: number | null;
  wallets: LiveWallet[]; events: LiveEvent[]; observedAt: string | null; fetchedAt: string;
  verification: Verification; warnings: string[]; source: string;
}
export interface HyperliquidPanel {
  mode: 'unavailable' | 'reported' | 'live'; observedAt: string | null;
  assets: { asset: string; markPrice: string; funding: string | null; openInterest: string | null }[];
  wallets: string[]; verification: Verification; warnings: string[]; source: string;
}
export interface LiveSnapshot {
  freshness?: Freshness;
  version: 1; id: string; mode: LiveMode; fetchedAt: string; observedAt: string | null; refreshMs: number;
  block: LiveBlock | null; providers: ProviderStatus[];
  wallets: LiveWallet[]; tokens: LiveToken[]; events: LiveEvent[]; rejectedEvents: LiveEvent[];
  stats: { trackedWallets: number; trackedTokens: number; reportedHeldUsd: number | null;
    reportedInitialUsd: number | null; verifiedEvents: number; reportedEvents: number;
    rejectedEvents: number; latestEventAt: string | null; verifiedWalletBalances: number };
  reconciliation?: Reconciliation;
  activity: LiveActivityBucket[];
  secondary: { bitcoin: BitcoinPanel | null; hyperliquid: HyperliquidPanel | null };
  warnings: string[];
  cursor: { fromBlock: number | null; toBlock: number | null; nextFromBlock: number | null;
    complete: boolean; overlapBlocks: number; historyTruncated: boolean };
}
export interface WalletSnapshot {
  freshness?: Freshness;
  mode: LiveMode; chain: LiveChain; address: string; fetchedAt: string;
  observedAt: string | null; block: LiveBlock | null; wallet: LiveWallet;
  events: LiveEvent[]; frontier: { address: string; chain: LiveChain; txHash: string; asset: string; amount: string; verification: Verification }[];
  providers: ProviderStatus[]; warnings: string[];
  cursor: { next: string | null; complete: boolean; fromBlock: number | null; toBlock: number | null };
}
export interface TransactionSnapshot {
  freshness?: Freshness;
  coverage?: { tokenLogs: boolean; nativeTraces: boolean; canonical: boolean; blockHash: string | null };
  mode: LiveMode; chain: LiveChain; txHash: string; fetchedAt: string; observedAt: string | null;
  events: LiveEvent[]; rejectedEvents: LiveEvent[]; providers: ProviderStatus[]; warnings: string[];
  verification: Verification; explorerUrl: string;
}
