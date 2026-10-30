# Live desk 2.1 · Retained observations and recovery

This release repairs a production failure in which an interrupted Worker request could leave later requests waiting on unfinished work from a different request. Recorded `/api/live` requests reached about 40 seconds and `/api/multichain` requests about 30 seconds before cancellation. The interface previously waited for the initial core response before opening its stream, so an upstream or lifecycle failure also removed the useful first view.

## Immediate, populated first view

The application includes a dated, lossless copy of the last verified production capture. React can render that capture synchronously, before any provider call. The restored investigation overview includes the original generated illustration, interactive Aave route, account panel, asset distribution and timeline, alongside the incident-wide activity feed, market panels, five-chain watch, news and generic network explorer.

The bundled capture contains 32 Ethereum wallets, 65 assets, 1,336 accepted Ethereum observations, 15 independently verified observations, 30 Bitcoin addresses and 40 route rows, 34 public market references, six additional-network seeds and 79 complete additional-network observations, and 11 attributed headlines. It provides known inspector state for 68 unique chain/address pairs. These are dated coverage counts, not an assertion that all rows are independently verified or that the data remain current. See `KNOWN-BASELINE.md` and `lib/data/known-manifest.json` for provenance.

## Recovery layers

1. The bundled known capture supplies the first render and a cold-start fallback.
2. A browser can restore its last completed observation, with the original timestamp and an explicit retained label. Browser storage is optional; quota or privacy-mode errors do not remove the bundled capture.
3. D1 stores losslessly compressed completed incident, wallet, transaction, multichain and news observations. The source checkpoint is persisted separately. Revision-checked writes prevent an older concurrent write from silently replacing newer state.
4. Request-local refresh work reads current providers and merges successful results into the retained evidence. HTTP responses and the initial SSE frame do not wait for provider refreshes.

The third migration, `drizzle/0002_good_wrecking_crew.sql`, adds `last_good_observations`. Apply all three migrations in order on a new independent deployment. Existing deployments apply only the pending migration. Runtime requests never create or alter tables.

## Freshness and merge rules

- A failed or absent balance read keeps the last available amount, its asset identity and original observation time.
- A successfully observed zero is a real value and replaces an older nonzero amount. An older or saved response cannot overwrite a newer zero.
- A retained observation can be newer than the bundled capture. Restoring it preserves that better evidence without describing it as a new network read.
- Per-asset freshness is separate from transport connectivity, chain proof, and the provenance of a retained price quote. A verified historical balance is still historical.
- Finalized history survives failed or bounded pages. Ethereum canonical replacement ranges and reorganization invalidations remove superseded proofs instead of reintroducing them from older caches.
- Disproved source claims stay in a separate rejected ledger. A source-reported transfer or sale is not promoted to independent chain proof by being cached.
- News fallbacks operate per publisher. A failure at one publisher does not erase the headlines already collected from another; a successful genuinely empty result is respected.

## Worker lifecycle

Module state retains completed plain data and expiring numeric refresh leases. It does not retain unresolved provider, RPC-queue or database-load promises for another request to await. Background work is attached to the originating request with `waitUntil`, capped below 30 seconds. An abandoned lease expires; it cannot permanently lock later refreshes. The stream emits known data immediately and checks for newly completed snapshots without awaiting another request's I/O.

Cloudflare documents the relevant [request and promise lifecycle errors](https://developers.cloudflare.com/workers/observability/errors/), [`waitUntil` behavior](https://developers.cloudflare.com/workers/runtime-apis/context/), and [Worker best practices](https://developers.cloudflare.com/workers/best-practices/workers-best-practices/).

## Coverage and provider configuration

Public sources remain enabled by default. `SOLANA_RPC_URL` accepts an operator-configured HTTPS Solana mainnet endpoint for balance, signatures and transaction details. `TRONGRID_API_KEY` adds an optional server-side TronGrid quota credential. Existing `ETHEREUM_RPC_URL` and `ALCHEMY_API_KEY` remain supported. Use server environment variables; never put real credentials in the frontend, repository or ZIP. See `DEPLOYMENT.md` for exact setup and `LIVE-SOURCES.md` for method and source coverage.

Retaining evidence improves availability; it does not create missing observations. This remains a request-driven collector with bounded history and provider quotas. It cannot guarantee an uninterrupted all-chain archive while no one is connected. Known observations remain visible during those gaps, with their actual age and coverage.

## Verification evidence

The source includes fixture tests for retained balances, explicit zeros, older responses, reorganization reconciliation, finalized history, baseline provenance, abandoned leases, independent request execution, D1 revisions and lossless compression. The ZIP's `release/` directory records the dated production acceptance results, including request cancellation and subsequent response timings. Those release records, rather than a permanently green badge, describe the actual check performed against the published origin.
