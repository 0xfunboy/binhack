# Deployment and operations · v2.1

This project runs a Vinext/React frontend and Cloudflare Worker API routes. Version 2.1 keeps the D1-backed Ethereum checkpoint and adds a losslessly compressed last-good observation store, alongside the synchronous known-data first view. It requires server behavior; a static host alone cannot run the monitor.

## 1. Install and develop

Use Node.js 24 LTS and the `pnpm@11.25.0` pinned in `package.json`.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Open the local URL printed by the server, normally `http://localhost:5173`. If Corepack is unavailable in your Node installation, install it first with `npm install --global corepack`. Retain `pnpm-lock.yaml` and avoid mixing package managers.

Freshly extracted source uses the portable execution profile and dependencies installed in this directory. No absolute tool path from the author's workspace is required. The original managed Site identity in `.openai/hosting.json` is not a credential for your Cloudflare account.

## 2. Configure optional providers

Copy `.env.example` to `.dev.vars` for local Worker development. On macOS/Linux use `cp .env.example .dev.vars`; in PowerShell use `Copy-Item .env.example .dev.vars`.

| Server variable | Purpose |
| --- | --- |
| `ETHEREUM_RPC_URL` | Your Ethereum mainnet HTTPS JSON-RPC endpoint. It takes priority when provided. |
| `ALCHEMY_API_KEY` | Optional indexed native-transfer access; also supplies the RPC URL when no explicit URL is set. |
| `SOLANA_RPC_URL` | Optional server-only HTTPS Solana mainnet JSON-RPC endpoint. It precedes the public fallbacks and must support `getBalance`, `getSignaturesForAddress`, and `getTransaction` with finalized commitment and JSON-parsed v0 transactions. |
| `TRONGRID_API_KEY` | Optional server-only TronGrid key, sent only to `https://api.trongrid.io` in the `TRON-PRO-API-KEY` header. |

The incident-wide live engine defaults to `https://eth.drpc.org`. The focused Aave/trace routes preserve their existing PublicNode/dRPC fallback path. Provider credentials remain server-side; do not use a `NEXT_PUBLIC_` prefix or place them in frontend URLs.

The other default providers are mempool.space, TronGrid, the fixed Solana/XRPL pools below, the reference tracker, Hyperliquid public market data and the three allowlisted RSS publishers. Their public access, quotas, history depth and supported methods can change. A free endpoint is not an unlimited or guaranteed indexing service.

| Network | Primary | Bounded fallbacks |
| --- | --- | --- |
| Solana mainnet | `https://api.mainnet-beta.solana.com` | `https://solana-rpc.publicnode.com` |
| XRPL mainnet | `https://s2.ripple.com:51234/` | `https://s1.ripple.com:51234/`, then `https://xrplcluster.com` |

These are read-only endpoints from the [Solana public-cluster documentation](https://beta.docs.solanalabs.com/clusters/available) and [XRPL public-server list](https://xrpl.org/docs/tutorials/public-servers), plus the existing PublicNode service. Solana's `api.mainnet.solana.com` alias was also checked but is not treated as an independent provider. A balance and recent history read succeeded against the selected official endpoints during the 30 October integration check; deployed-origin availability must still be checked after publishing.

The adapters try each configured endpoint at most once per RPC call, with a 4.5-second per-attempt limit and a 20-second XRPL or 22-second Solana wallet budget. Calls are paced at least 350 ms apart per endpoint using numeric reservations, without sharing request-owned promises. HTTP 429 starts a cooldown of at least 60 seconds, respecting a longer `Retry-After`; network and HTTP failures start a 30-second cooldown. Solana transaction-detail decoding uses at most two workers and reuses up to 300 finalized decoded results for ten minutes. Failed pages remain partial and retryable.

An event's `source` records the endpoint that supplied its evidence. Provider `covers` includes the actual successful RPC URL. Successful fallback preserves explicit failure/cooldown warnings, while exhausted fallbacks expose sanitized provider/error codes. A successful logical read after fallback does not erase the earlier failed attempt. No missing balance becomes zero.

For a configured Solana endpoint, the public evidence label is `configured-solana-rpc`; the endpoint's path, query string and credentials are never returned. For example, the [documented Helius RPC URL](https://www.helius.dev/blog/introducing-gettransfersbyaddress) is `https://mainnet.helius-rpc.com/?api-key=YOUR_API_KEY`. This app uses standard RPC history methods, not the provider-specific paid transfer endpoint. Select a provider plan that permits the required methods and monitoring volume. [TronGrid's API key guidance](https://developers.tron.network/reference/select-network) recommends authenticated production access; its key identifies API requests and does not grant signing authority. Neither option requires a wallet private key or seed phrase.

During the deployed-origin check on 30 October, public Solana history was intermittently blocked with HTTP 403 or rate-limited, even when a finalized balance succeeded. A dedicated `SOLANA_RPC_URL` addresses that access gap. RSS, XRPL and the checked Tron reads did not require new credentials during that check. Provider availability is reported per attempt, not assumed from a successful test on another machine.

News and multichain fetches use `redirect: 'manual'` and explicitly reject HTTP 300–399. Cloudflare Workers throws synchronously for `redirect: 'error'`. The current compatibility date also enables [custom outbound ports](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#allow-specifying-a-custom-port-when-making-a-subrequest-with-the-fetch-api); Cloudflare-proxied origins remain subject to its supported-port rules. Ripple's documented JSON-RPC port is 51234.

## 3. Validate and build

```sh
corepack pnpm exec tsc --noEmit
node tests/run-trace-tests.mjs
node tests/run-live-tests.mjs
node tests/integrity.mjs
node lib/news/test.mjs
node lib/multichain/test.mjs
corepack pnpm build
```

The build creates frontend assets and the Worker under `dist/`, including `dist/server/wrangler.json`. Rebuild generated outputs after source changes. The database migrations are `drizzle/0000_fast_spencer_smythe.sql`, `drizzle/0001_live_state_revision.sql`, and `drizzle/0002_good_wrecking_crew.sql`; apply them in that order to a new database. The third creates the last-good observation store.

### Local persistent cursor

After building, initialize the local D1 table:

```sh
corepack pnpm exec wrangler d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_fast_spencer_smythe.sql
corepack pnpm exec wrangler d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_live_state_revision.sql
corepack pnpm exec wrangler d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_good_wrecking_crew.sql
corepack pnpm start
```

The local preview uses `.wrangler/state` and the configured `DB` binding. An uninitialized database does not fabricate successful persistence: the live API surfaces a storage warning and still attempts current public reads. Apply only migrations not already applied to that database. The first creates the state table; the second adds revision control; the third creates the complete last-good observation store. Together they enable checkpoint and observed-data recovery across local restarts. This local state is intentionally absent from the ZIP.

`pnpm start` is a production-build preview, not a production deployment. Use the URL printed by Wrangler. Development and preview can have different network access; test public providers at the deployed origin too.

## 4. Deploy to your own Cloudflare account

Authenticate and create a D1 database:

```sh
corepack pnpm exec wrangler login
corepack pnpm exec wrangler d1 create funboy-live-state
```

Copy the returned database UUID. It is an identifier, not a secret. The Vite configuration accepts it through `FUNBOY_D1_DATABASE_ID` at build time, and optionally `FUNBOY_D1_DATABASE_NAME`.

macOS/Linux:

```sh
export FUNBOY_D1_DATABASE_ID=YOUR_DATABASE_UUID
export FUNBOY_D1_DATABASE_NAME=funboy-live-state
corepack pnpm build
```

PowerShell:

```powershell
$env:FUNBOY_D1_DATABASE_ID="YOUR_DATABASE_UUID"
$env:FUNBOY_D1_DATABASE_NAME="funboy-live-state"
corepack pnpm build
```

Replace `YOUR_DATABASE_UUID` with the actual ID. The all-zero placeholder is for local development and must not be used for your remote database. Set these values again in any CI environment that rebuilds the site.

Apply the schema to your remote database, then deploy the Worker and its assets:

```sh
corepack pnpm exec wrangler d1 execute DB --remote --config dist/server/wrangler.json --file drizzle/0000_fast_spencer_smythe.sql
corepack pnpm exec wrangler d1 execute DB --remote --config dist/server/wrangler.json --file drizzle/0001_live_state_revision.sql
corepack pnpm exec wrangler d1 execute DB --remote --config dist/server/wrangler.json --file drizzle/0002_good_wrecking_crew.sql
corepack pnpm exec wrangler deploy --config dist/server/wrangler.json --name funboy-onchain-analysis
```

Choose a unique Worker name if necessary. The build's generated configuration supplies the Worker entrypoint, static asset directory and D1 binding. Do not deploy only `public/` or `dist/client/`; that omits the APIs.

For updates through the existing Sites workflow, preserve the project ID and `.openai/hosting.json` declaration `"d1": "DB"`. The managed publication path provisions the database binding and applies the tracked migration. An independent deployment uses your own account and database, without transferring ownership of the original Site.

### Production secrets and domain

In your Worker settings, add optional `ETHEREUM_RPC_URL`, `ALCHEMY_API_KEY`, `SOLANA_RPC_URL` and `TRONGRID_API_KEY` as server secrets when used. The project retains Node.js compatibility and a supported compatibility date. Do not copy development credentials into the ZIP or repository.

Configure a domain using the Worker's Domains & Routes settings. Update `metadataBase` in `app/layout.tsx` for that domain and rebuild. The original owner-private review Site uses `noindex`; change robots metadata only when you intend a public, indexed deployment.

RSS inherits the deployment's access rules. Public RSS subscriptions require a public origin or a reader capable of the configured authentication. The X share action opens a compose page only after a click; it does not publish automatically.

## 5. Runtime acceptance checks

| Endpoint or feature | Expected result |
| --- | --- |
| `/` or `/#tab-live` | Live desk with four language choices, feed, multichain view, charts, sources, RSS and @funb0tnft. |
| `/api/live` | Snapshot with actual `mode`, checkpoint, events, rejected claims, provider statuses and a coverage cursor. |
| `/api/stream` | `text/event-stream`; actual `snapshot` and periodic `heartbeat` messages; bounded reconnection. |
| `/api/wallet?chain=ethereum&address=0x5227f603c1ee34ce3c06efe6477003bdfccb2f8c` | Collector balances/history with provenance and a followable cursor or explicit partial state. |
| `/api/multichain` | Per-provider Tron/Solana/XRP observations; no silent zero substitution. |
| `/api/news?scope=incident` and `/api/rss?scope=incident` | Attributed headlines or an explicit unavailable/degraded result. |
| Network explorer | Address entry, node selection, filters, recipient expansion, transaction inspection, pause/resume and exports work. |
| Aave monitor | The saved finalized checkpoint stays dated; live refresh obtains a new observation when supported. |

A green streaming connection does not imply every upstream source is fresh. Compare `fetchedAt`, `observedAt`, each provider's state and the block timestamp. The receipt inspector may promote an indexed event only when its independent proof succeeds.

Optional read-only integration checks:

```sh
node tests/run-live-tests.mjs --live
node lib/news/test.mjs --live
node tests/check-live-providers.mjs
```

If your Node environment relies on outbound proxy variables, use `node --use-env-proxy` where supported. These scripts read public data and never sign or broadcast transactions.

## 6. Refresh and retention model

| Component | Target cadence | Scope |
| --- | --- | --- |
| Core snapshot/SSE | 15 seconds, request-local background reads | Shared within an active server instance; polling fallback. |
| SSE heartbeat | 10 seconds | Transport liveness only. |
| Selected explorer wallet | 45 seconds while unpaused | Current selected address; saved watchlist entries are navigation shortcuts. |
| Tron/Solana/XRP overview | 60 seconds | Provider-specific bounded account/history queries. |
| News | 120 seconds in the browser | Completed 90-second server cache plus per-publisher durable last-known observations. Original publication and retrieval dates remain visible. |
| Optional Aave refresh | 60 seconds when enabled and visible | Separate focused account monitor. |

Network latency, timeouts and quotas can extend these intervals. The stream reconnects periodically. D1 stores a bounded Ethereum cursor, up to 1,000 verified events, 100 rejected claims and 100 watched addresses. Stored state is capped at 1.7 MB; old retained observations can be trimmed. Revision-based compare-and-swap updates reject conflicting writers. A legitimate reorg can rewind the checkpoint; conflicting state is reloaded before another save. This cache is not a complete append-only ledger.

News and additional-chain routes return curated baseline or durable last-known data before attempting network refreshes. Each refresh is attached to the request's `waitUntil` context. Only completed data and expiring numeric scheduling metadata survive between requests, so cancellation cannot leave another visitor waiting on an abandoned I/O promise. Additional-chain observations are stored by chain and case-sensitive address; headlines are stored by publisher. Failed sources retain original observation dates, while a successful zero balance or successful empty feed replaces its previous value. History is a bounded union of observed events, with pagination and coverage limits still exposed.

Ethereum catch-up covers at most 200 blocks per refresh plus the current window, with a 12-block overlap. Latest checkpoints can reorganize. Pending catch-up, uncertain indexing, proof failures and history caps remain visible. New positive EOA recipients can be added conservatively; shared protocol contracts are not automatically expanded into unrelated users.

The application performs work when requested. It does not include a Cron Trigger, unattended archival indexer, per-user server alert subscriptions, an X API subscription or proof of all cross-chain payouts. An always-running collector would need its own schedule, durable full event store, provider capacity and reorg policy. Do not describe this request-driven cache as guaranteed 24/7 capture.

## 7. Interpreting incomplete data

- `snapshot`: saved/source fallback remains dated; no successful fresh chain read is implied.
- `degraded` or `partial`: some providers, history pages or trace classes were not fully available.
- `cursor.complete: false`: more history or an unresolved gap remains; follow the returned cursor rather than guessing page numbers.
- Unknown balances, decimals, prices and timestamps remain `null` or unavailable, never a manufactured zero.
- Source sale labels, destination names and initial loss estimates remain attributed reports.
- Canonical asset identity, chain event existence, protocol behavior and address ownership are separate verification questions.

See [LIVE-ENGINE.md](LIVE-ENGINE.md) and [LIVE-SOURCES.md](LIVE-SOURCES.md) for provider contracts, proof requirements and public-source references.
