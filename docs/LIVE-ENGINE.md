# Live incident monitor

The incident monitor combines independent Ethereum reads with an explicitly labeled reference history. It monitors the entire known address set rather than only the Aave borrower. Reference labels, token prices, initial-loss estimates, and wallet attribution remain source-reported. An event is promoted to verified only when the relevant evidence and asset identity pass the checks described below.

## Endpoints

| Endpoint | Response | Purpose |
| --- | --- | --- |
| `GET /api/live` | `LiveSnapshot` | Current provider snapshot, all tracked wallets, reported token totals, verified and reported events, coverage and secondary panels. |
| `GET /api/stream` | Server-sent events | `snapshot` contains the same `LiveSnapshot`; `heartbeat` contains `{at}`; `status` reports a temporary failure; `reconnect` asks the browser to reopen the stream. |
| `GET /api/wallet?chain=ethereum&address=0x...` | `WalletSnapshot` | Current native/ERC20 balances, outgoing token history and native history, paginated exploration, observed counterparties. |
| `GET /api/wallet?chain=bitcoin&address=bc1...` | `WalletSnapshot` | Bitcoin confirmed balance, exact transaction outputs, and Esplora pagination. |
| `GET /api/transaction?chain=ethereum&hash=0x...` | `TransactionSnapshot` | Successful receipt, actual token emitters, native call traces and conservative swap classification. Optional `address` adds an investigator's subject address. |
| `GET /api/transaction?chain=bitcoin&hash=...` | `TransactionSnapshot` | Exact Bitcoin transaction outputs. Multi-input transactions do not receive an invented single sender. |

The authoritative TypeScript contract is `lib/live/types.ts`. A `null` value means unavailable or inapplicable. It must not be rendered as zero.

## Update mechanics and continuity

The first `/api/live` response and the first SSE `snapshot` frame contain known data immediately. A cold instance uses the dated bundled baseline; a warm instance uses its last completed snapshot. `fetchedAt` and each original `observedAt` remain unchanged. Optional `freshness` metadata separates the current `checkedAt` from the time of the underlying observation and identifies `fresh`, `retained` or `baseline` data. A cached baseline is never described as a new live observation.

Refresh work belongs to the current request and is explicitly registered with the Worker execution context's `waitUntil`. No request waits on another request's unresolved refresh, database-load or HTTP-wrapper promise. Only completed plain data and expiring numeric lease metadata survive between requests. An abandoned owner can delay another attempt only until its lease expires. Background work is bounded below the Worker's 30-second post-response lifetime, with a 15-second refresh target. SSE checks for completed snapshots every second, sends a heartbeat every 10 seconds, and closes after about 110 seconds. The server advertises a five-second retry; the client reconnects after seven seconds and polls independently. Heartbeats indicate an open transport, not new chain data.

A failed provider cannot erase a previously observed wallet, token, event history, Bitcoin reference panel or market quote. Merging operates per wallet and per asset. Freshly verified zero balances replace older nonzero balances; missing fields do not become zeros. Stored fields keep their own observation times and a retained status. A retained quote has separate `priceFreshness` metadata when a newer quantity is valued with that older quote. Confirmed replacement ranges and reorganization invalidations remove superseded verified events, so retaining history does not resurrect orphaned proof. Rejected source claims remain quarantined.

The complete merged incident snapshot is saved in `last_good_observations`, separately from the canonical Ethereum cursor state. Known wallet and transaction inspectors also retain completed results by subject and page. D1 payloads use lossless gzip when large; revision checks reject a stale concurrent write. A failed initial storage read never authorizes a replacement write. Unknown addresses without any prior observation still require an actual bounded provider read; the server does not invent a balance or transfer history.

Independent Ethereum scanning uses a fresh latest block, a moving 30-block window, and the union of source-listed, curated case, and observed counterparty addresses. ERC20 filtering uses the known incident contracts that match the canonical registry, with the actual emitting contract checked again locally. Native movement comes from `trace_filter`, followed by full transaction traces and receipt checks. Unknown tokens discovered in candidate receipts or wallet inspections remain unverified and receive no dollar valuation. Unknown assets are not silently assumed to be ETH or a well-known stablecoin.

This is an on-demand monitor. It does not run an unattended background indexer when no one is requesting the site. The optional persistence adapter stores the latest successful checkpoint, up to 1,000 verified events, 100 rejected claims, and 100 watched addresses. Reopening can perform a bounded historical catch-up of up to 200 blocks per refresh in addition to the latest window. A pending or failed catch-up remains visible in the coverage cursor and warnings. First use begins with the recent block window and the dated research evidence; it does not pretend to have independently indexed the incident from its beginning.

`createLiveEngine(previousSnapshot, store)` constructs a request-local provider engine. Its `restoreLiveState` and `exportLiveState` methods keep canonical tracing state separate from the retained presentation snapshot. The Sites/D1 wrapper creates a fresh revision adapter for each refresh. Persistent storage errors are returned as warnings and do not fabricate a successful save. D1 writes compare the exact loaded revision and increment it atomically; a stale isolate cannot overwrite a concurrent update, while a legitimate reorganization can move the block cursor backward. A conflict forces an authoritative reload on the next uncached refresh and clears the stale local proof cache. Failed loads are retried and never authorize replacement writes. Restored events pass full shape and exact-amount validation. Retention is ordered by block and event time, so a late historical catch-up does not displace newer observations merely because it arrived last.

Apply all three included migrations: `0000_fast_spencer_smythe.sql`, `0001_live_state_revision.sql`, and `0002_good_wrecking_crew.sql`. The second adds revision checks to existing cursor state; the third adds retained public observation snapshots. Existing data is preserved.

## Verification, identity and false activity

Ethereum identity is contract-based. The bundled registry contains the official Uniswap mainnet token list, the Aave address book's stablecoin/WETH contracts, and separately sourced issuer overrides. Issuer override decimals were checked through `decimals()` reads. The registry and its sources are in `lib/live/registry.ts` and `canonical-tokens.json`.

Each token event carries its emitting `tokenAddress`, integer `rawAmount`, decimals, transaction hash, block and log index. Fake contracts named “ETH” cannot become native ETH. Unknown emitters do not receive a canonical symbol or a price. Source amounts originally expressed as floating-point numbers retain `rawAmount: null` until independently reconciled.

Receipt reconciliation validates the transaction and block identities and successful execution. Native value decoding excludes `delegatecall` and `callcode`, which do not transfer their inherited `msg.value`. It also excludes reverted frames and their descendants. A missing ancestor, malformed trace tree or unsupported value-bearing contract creation prevents a complete-coverage claim. A fake ETH claim that actually corresponds to an ERC20 event is placed in `rejectedEvents`; it does not contribute to verified activity or dollar flow.

The historical five-hop Aave-related route is bundled as dated explorer evidence. Its timestamps remain the original transaction times and its warnings explicitly distinguish historical evidence from a current snapshot. The route's mixed balances are not all labeled as borrowed funds.

## Swaps and sale pressure

A `Sell (DEX)` label from the source remains in `sourceClassification`; it does not automatically become a verified swap. Verified Uniswap V2/V3 classification requires a Swap event from a pool whose address is confirmed by the official factory's `getPair` or `getPool` registry. Wallet input must lead to that pool, and observed output must be linked back to the wallet. WETH-to-ETH output additionally requires the matching canonical WETH transfer, withdrawal and successful native trace. Complex routes that do not satisfy this narrow proof remain transfers or unclassified interactions.

`swap.inputAmount` and `swap.outputAmount` describe that checked transfer path. `swap.inputUsd` is a reference-price estimate for the input, not the realized sale proceeds. A transaction can have multiple transfer rows, so transaction-level swap metrics must deduplicate by transaction hash. Source-reported sales and verified swaps must remain separate.

Optional `marketCapUsd` and `volume24hUsd` are source-reported market data. Holdings divided by market capitalization or daily volume describe exposure, not a prediction of price impact or a quantity proven to have been sold.

## Wallet exploration and Bitcoin

Ethereum wallet history is obtained from Blockscout's indexed APIs and labeled accordingly. An indexed row is not silently promoted to an independently checked receipt. The transaction inspector can obtain that proof. Cursor state is scoped to the requested wallet and includes independent token/native/internal pagination positions, so partial providers can be retried without skipping unseen pages. Current canonical balances can be verified through a pinned Multicall3 read. Read failures preserve the unavailable/partial status rather than becoming zero balances.

The automatic frontier follows at most four newly observed positive recipients per refresh and never exceeds 100 watched addresses. A recipient is added only if its code is empty at the checkpoint. Pools and other contracts are not expanded into unrelated users' activity. The label is **Observed counterparty**; no shared ownership is inferred.

Bitcoin reference routes remain source-reported because pairwise arrows can duplicate a shared multi-input transaction's outputs. The wallet and transaction inspectors use the public mempool.space Esplora API. Each output appears once with exact satoshis. If multiple input addresses participated, `from` is null and the allocation limitation is explicit. Neither change-output ownership nor unique “stolen satoshis” is assumed. The Hyperliquid panel contains public market context only; no incident account on Hyperliquid has been established.

## Providers and operations

The live module defaults to the documented free `https://eth.drpc.org` Ethereum endpoint. The PublicNode free endpoint returned a specific archive-token requirement for trace methods during validation, so the live module uses the available free dRPC capability. Existing Aave/trace endpoints keep their separate provider configuration. An explicitly configured `ETHEREUM_RPC_URL` or `ALCHEMY_API_KEY` always takes precedence and is never silently replaced by the live module. Credentials are never returned to the browser.

Provider calls are read-only and bounded by the existing request budget, timeouts and retry limits. The live refresh has an approximately 21-second provider deadline inside a bounded background refresh. The server does not accept arbitrary provider URLs from query parameters. Shared caching, HTTP route rate limits, SSE connection limits, response size caps, node/event bounds and conservative pagination protect public providers. Free endpoints can throttle or refuse methods; provider status and coverage remain visible.

Latest blocks can reorganize. Recent cached proofs are evicted for revalidation, overlapping observations are replaced, and the pinned head hash is checked again. A changed checkpoint invalidates recent observations and requests a retry. There is no guarantee of archival completeness, exchange attribution, cross-chain matching, or permanent retention without a dedicated indexer and retention policy.

## Tests

```sh
node tests/run-live-tests.mjs
corepack pnpm exec tsc --noEmit
```

The fixture suite covers exact integer decoding, spoof-token quarantine, reverted/malformed native traces, pool-linked swap constraints, Multicall3 decoding and balance index preservation, Bitcoin multi-input ambiguity, address-scoped cursors and reported-versus-verified activity accounting. Persistence fixtures exercise the actual SQLite statements for concurrent writes, reorganization rewinds and the additive migration, as well as shared load failures, authoritative reloads, shape validation and chronological retention. A captured real provider response with 12 verified events, two swaps, five historical null block hashes and one rejected claim is round-tripped through the cursor adapter. Additional fixtures cover failed-provider retention, fresh zero replacement, baseline freshness, older-response rejection, reorganization removal, price provenance, case-sensitive non-EVM addresses, lease expiry, request isolation and lossless complete-snapshot storage. The actual bundled baseline passes the retained-snapshot schema without dropping its history or rejected claims.

An optional read-only integration check uses the currently configured providers:

```sh
node tests/run-live-tests.mjs --live
```

It prints bounded provider/coverage diagnostics. Set `LIVE_SMOKE_OUTPUT` to a local file path to retain the full result. The test runner uses a temporary transpilation directory and removes it afterward. It does not deploy or broadcast transactions.

## Primary references

- [Uniswap official default token list](https://github.com/Uniswap/default-token-list/blob/main/src/tokens/mainnet.json)
- [Multicall3 deployment registry](https://github.com/mds1/multicall3/blob/main/deployments.json)
- [Uniswap Ethereum deployments](https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments)
- [dRPC Ethereum API](https://drpc.org/docs/ethereum-api)
- [Mempool REST API](https://mempool.space/docs/api/rest)
- [Hyperliquid info API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)

See `docs/LIVE-SOURCES.md` for the research handoff, exact endpoints and observed source limitations.
