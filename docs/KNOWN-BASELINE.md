# Recorded baseline and offline behavior

The application ships a populated, dated observation set for first paint and provider outages. These are retained public observations, never a claim that a new network read has succeeded.

## Contents

The main capture was completed on **30 October 2026 at 07:41:48.686 UTC**. The Ethereum checkpoint is block **26,304,143**, timestamped **07:41:23 UTC**. Observation, source-fetch, article-publication, and provider-check times retain their separate meanings.

| Section | Recorded coverage |
| --- | --- |
| Ethereum | 32 wallet records, 65 assets, 1,336 accepted event rows |
| Evidence status | 15 independently verified rows, 1,321 source-reported rows, 3 separately rejected claims |
| Bitcoin | 30 source-reported wallet records and 40 route rows; a separate checked wallet inspector retains 22 event rows |
| Hyperliquid | 34 public market observations; no incident account or position attribution |
| Additional networks | Six documented Tron, Solana, and XRP Ledger seeds; 79 fully retained event records |
| News | 11 publisher-linked incident headlines with original publication dates |
| Inspector coverage | A synchronous, bounded wallet snapshot for each of the 68 unique chain/address pairs |

The Ethereum source capture originally contained 1,338 accepted rows. Two specific native-ETH claims contradicted by retained receipt evidence were moved to the rejected ledger. The already rejected third claim remains quarantined. Their genuine custody-route transactions and verified swaps remain available.

The earlier multichain smoke report listed 80 rows but retained reduced fields only. One older 0.001 SOL summary lacks its complete saved transaction response. That row is not reconstructed from a signature alone. The newer 79 normalized records retain actual timestamps, exact integer units, source URLs, and evidence descriptions.

## Data files and provenance

`lib/data/known-live.json`, `known-multichain.json`, `known-news.json`, and `known-wallets.json` use versioned envelopes containing the original capture time, source-report identity, source checksum, curation notes, and data. `known-manifest.json` records file checksums, payload sizes, clocks, and coverage counts. No site authorization headers, private tokens, or deployment credentials are included.

The primary source is the successful production probe at `research/upgrade/production-live-probe.json`. Earlier successful inspector data and `public/data/feed-integrity.json` supply additional history and precise rejection evidence. Research capture paths identify provenance; they are not runtime dependencies.

The live JSON uses a lossless tuple table for repetitive reference-feed rows. Each tuple stores the transaction hash, original source index, original timestamp, dictionary indices for addresses and asset identity, source amount, source USD estimate, and source classification. The decoder restores the explicitly source-reported status, unknown chain classification, null exact raw amount, original source URL, and receipt-verification warnings. Any row that does not exactly match that template remains a complete event object. All independently verified events and rejected claims remain complete objects.

This retains the full recorded route history in approximately **350 KB** for the core file. All four payload files together occupy approximately **595 KB**, or **142 KB compressed with gzip**. Runtime expansion is synchronous, requires no network or credentials, and is cached internally. Accessors return independent copies so one consumer cannot corrupt the next visitor's baseline.

## Accessors

`lib/known-baseline.ts` exports:

```ts
getKnownLiveSnapshot(): LiveSnapshot
getKnownMultichainOverview(): MultiChainOverview
getKnownNewsFeed(scope?: 'incident' | 'all'): NewsResult
getKnownWalletSnapshot(chain: LiveChain | string, address: string): WalletSnapshot | null
getKnownBaselineMetadata()
```

The main and wallet snapshots use `mode: 'snapshot'`. Multichain and news use their existing degraded mode. Successful recorded provider reads are marked cached, and every result includes `KNOWN_BASELINE_NOT_CURRENT`. Wallets, individual holdings, tokens, and supported snapshot objects carry `freshness.state: 'baseline'` with their retained observation time. A null source observation time remains null, including Hyperliquid's timestamp-free response and source prices without a validated update time.

Wallet inspection can combine a recorded history with newer recorded balances for the exact same chain/address. Retained holdings preserve their own timestamps, and balances missing from a later partial observation are not silently converted to zero. These bounded event sets are not a complete address index. A historical pagination cursor is preserved where one was actually captured; completeness is false for the baseline. Unknown addresses return null.

News requested with scope `all` can begin with the known incident subset, carrying `KNOWN_NEWS_INCIDENT_SUBSET_NOT_COMPLETE_ALL_NEWS`, until the wider source feed refreshes. Headlines remain in their original source language and do not become independently verified blockchain evidence.

## Interpretation limits

Verification and freshness are different properties. A historical verified balance remains a verified reading at its original time; it is not a current balance. A source-reported ownership label remains source-reported even when the address balance was independently read.

jUSDT is retained as its own deposit-token unit, never as an equal quantity of USDT or dollar value. No combined multichain dollar total is fabricated. A BTC route may reuse transaction outputs, and transfer rows cannot be added as separate sales. Verified swap input valuations retain their reference-price provenance; they are not realized sale proceeds.

## Validation

Run the targeted checks with Node 22.13 or later:

```sh
node --experimental-strip-types tests/known-baseline.mjs
```

The checks cover retained breadth and clocks, tuple uncertainty, precise rejected-claim exclusions, verified swap amounts, exact integer units, all 68 known addresses, historical freshness flags, news dates, defensive copies, payload checksums, and absence of embedded access credentials.
