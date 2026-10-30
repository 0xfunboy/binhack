# Live sources and evidence boundaries

Research and API checks performed on 30 October 2026. These are public read-only sources. Availability, rate limits, coverage, and chain head can change. The application must expose the actual checkpoint and partial status returned by each subsystem.

## News and RSS

`GET /api/news?scope=incident` returns recent Binance incident headlines. `scope=all` returns broader crypto headlines from the same sources. The default is `incident`. Unknown parameters and duplicate `scope` parameters return HTTP 400. There is no user-controlled fetch URL.

| Source | Fixed feed | Classification |
| --- | --- | --- |
| Aave governance | https://governance.aave.com/latest.rss | Protocol community forum, including posts by community members |
| CoinDesk | https://www.coindesk.com/arc/outboundfeeds/rss | Media |
| Decrypt | https://decrypt.co/feed | Media |

At 06:41:05 UTC on 30 October, all three feeds responded successfully. The incident filter returned 11 headlines. This is a test result, not a permanent live count.

Only each original headline, original URL, publisher, and publication time are redistributed. Article text is not returned or stored in the public result. Feed descriptions are inspected temporarily to identify relevant incident headlines and are then discarded. A matching story must mention Binance and a security, exploit, funds, withdrawal, or related incident term. The broad feed is available because an editorial filter can miss a relevant story.

Headlines remain in the source language, currently English. Interface translations do not imply that a publisher's title has been translated or independently verified. Aave forum posts are not automatically official Aave statements. A successful retrieval is also not evidence that a headline's claim is true.

### JSON contract

```typescript
type NewsResult = {
  mode: 'live' | 'degraded' | 'unavailable';
  fetchedAt: string; // UTC retrieval attempt for this cached bundle
  scope: 'incident' | 'all';
  items: Array<{
    id: string;
    title: string;
    url: string;
    publisher: string;
    publishedAt: string | null; // publisher's publication time
    category: 'protocol' | 'media';
    language: 'en';
    sourceId: string;
  }>;
  sources: Array<{
    id: string;
    label: string;
    url: string;
    status: 'ok' | 'cached' | 'unavailable';
    itemCount: number; // matching items before the overall 30-item cap
    lastPublishedAt: string | null;
    observedAt: string | null; // last successful retrieval of this source
  }>;
  warnings: string[];
};
```

The result contains at most 30 items, deduplicated by canonical article URL and ordered by publication time. Missing dates remain null. Dates more than ten minutes in the future are excluded. The source counts may exceed the displayed total because of the combined 30-item cap. `lastPublishedAt` concerns the complete source feed, including stories outside the incident filter.

The server shares one completed 90-second cache between the two scopes and RSS. Each source has an eight-second request timeout, a 1.5 MB decompressed response limit, a 120-item parsing limit, and a 120,000-character per-item limit. D1 stores the last successful feed separately for each publisher with revision control. A cold instance loads those observations or the included dated baseline, returns them promptly, and schedules a request-bound refresh. An outage has no arbitrary 30-minute deletion threshold: the retained feed stays explicitly `cached`, preserving original publication and retrieval dates. A successful empty feed replaces old headlines. A failure never generates replacement headlines.

The reader supports the RSS 2.0 format actually provided by the three allowlisted publishers. It does not interpret a general XML document. DTDs and entity declarations are rejected; HTML and scripts are removed; only HTTPS article URLs on each publisher's allowlisted hostnames survive. Fetch redirects are rejected. The CoinDesk source deliberately uses the final URL without a trailing slash.

`GET /api/rss?scope=incident` and `GET /api/rss?scope=all` export the same attributed headlines as RSS 2.0. Each item links directly to its publisher and carries the original publication time when present. The feed response exposes `X-Feed-Status`. An empty feed after a total source outage is not a claim that no news exists.

Run `node lib/news/test.mjs` for the parser, query-validation, availability, and cache checks. Add `--live` to fetch the fixed publishers. In environments configured with proxy variables, Node may require `--use-env-proxy`.

## Social sources

The brand account is [@funb0tnft](https://x.com/funb0tnft), supplied by the user. Additional outbound research links are [Binance](https://x.com/binance), [ZachXBT](https://x.com/zachxbt), and [PeckShield](https://x.com/peckshield). A profile link does not assert that the account has published a new incident update or endorsed this project.

X can block or require authentication for embedded timelines. Third-party embeds should load only after a reader chooses to load them, with an ordinary profile link available if the embed is unavailable. This project does not post, comment, follow, or send messages on a user's behalf.

## Reference tracker

The reference is [Binance Hack Watch](https://binance-hack-watch.vercel.app/#tab-live). Its public `GET /api/data` response supplies address candidates, token candidates, source-reported balances, transfer claims, and descriptive destination labels. Its `updated` field is a clock string, not a complete authoritative UTC observation timestamp; `partial` reports incomplete processing. Our request time must not replace the source's observation time.

The reference frontend requests `/api/data` every 15 seconds, `/api/btc` every 30 seconds, and Hyperliquid market data every 120 seconds. It uses a local snapshot as a fallback. Its observed features include token search, token allocation, sell-pressure rankings, transaction filters, cumulative sales charts, a timeline, destination categories, wallet tables, Bitcoin hops, market context, community comments, and viewer presence. No RSS/news module was present in the inspected frontend.

The reference subscribes to all ERC-20 `Transfer` logs whose indexed sender matches a watched wallet. Its public WebSocket endpoints are `wss://ethereum-rpc.publicnode.com` and `wss://eth.drpc.org`. Its subscription does not restrict the emitting contract. An arbitrary token can emit a plausible-looking sender, recipient, symbol, and amount. The resulting log is not proof that native ETH or a canonical stablecoin moved.

The prior investigation confirmed this failure mode in transaction `0x31d59cf7f68a29bb531c3833f7badfa046b810a738c5e69b3efc2ec5b42c1137`. The feed's purported 23,314.5 ETH movement was a log emitted by a different ERC-20 contract. The receipt proof is included in `public/data/feed-integrity.json`. The proof establishes an asset-identity mismatch, not the identity or motive of the token's deployer. The reference data remains useful as a discovery queue, with explicit source-reported status until independent checks succeed.

Source text such as `Sell (DEX)`, `UniswapV3Pool`, `bridge`, or an exchange name is not transaction proof. A token sent to a pool can be a liquidity operation or unrelated action. A bridge interaction is not proof of the matching destination-chain payout. A busy Bitcoin address is not proof of exchange ownership.

## Ethereum

Public JSON-RPC reads use `https://ethereum-rpc.publicnode.com`, with configured providers and existing application fallbacks as available. Record the block number, block hash, and finality for reads. The latest head can reorganize; finalized Aave snapshots and latest activity must not be conflated.

Canonical asset identity uses chain ID and contract address. The [Uniswap-maintained default token list](https://github.com/Uniswap/default-token-list/blob/main/src/tokens/mainnet.json) matched 54 ERC-20 contract candidates in the inspected reference dataset. This identifies contracts in that registry; it is not approval of an investment or proof of a wallet's ownership. Unmatched assets need an issuer or similarly defensible contract source before receiving canonical status or USD valuation.

Additional primary contract sources checked:

| Asset | Ethereum contract | Primary source |
| --- | --- | --- |
| WLD | `0x163f8c2467924be0ae7b5347228cabf260318753` | https://whitepaper.world.org/designing-for-scale/2025-08-04 |
| USDe | `0x4c9edd5852cd905f086c759e8383e09bff1e68b3` | https://docs.ethena.fi/api-documentation/overview |
| WBETH | `0xa2e3356610840701bdf5611a53974510ae27e2e1` | https://www.binance.bh/en-BH/support/faq/detail/e252366155174ba6887f6b32e3798273 |
| FDUSD | `0xc5f0f7b66764f6ec8c8dff7ba683102295e16409` | https://www.firstdigitallabs.com/fdusd |

All four returned 18 from their `decimals()` call during this check. WBETH's conversion rate is not a constant one ETH per WBETH, so an ETH market price cannot be substituted without an exchange-rate adjustment.

Batch reads may use Multicall3 at `0xcA11bde05977b3631167028862bE2a173976CA11`. [The project's deployment registry](https://github.com/mds1/multicall3/blob/main/deployments.json) lists this address on Ethereum mainnet. Use `eth_call` at a pinned block and inspect each subcall's success independently. A failed token read remains missing, not zero.

### Swap evidence

The official [Uniswap V2](https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments), [V3](https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments), and [V4](https://docs.uniswap.org/contracts/v4/deployments) deployment registries identify the relevant factory and router contracts. For V2/V3 pool evidence, read the candidate pool's factory, tokens, and fee where applicable, then ask the official factory to return the registered pool. A `Swap` event signature alone is insufficient.

Two independently checked examples:

| Transaction | Transaction sender | Factory-registered pool | Assets |
| --- | --- | --- | --- |
| `0x03ff245f6f3404bc7f2966c1ee1964d9919537713d856c9207ea479e904ce080` | `0x8c7111e9a3270457b76f0bd137209089047a6aa4` | `0x841820459769cd629b10a36fd12e603938cc2679`, V3 fee 10000 | WLD / WETH |
| `0xd61937b3ee1f614b8948294191b249940ebc83779dc63abbd52ff7a22d9400ac` | `0x600d6f00eadabdb514561ceeb43730a7103e8298` | `0x11950d141ecb863f01007add7d1a342041227b58`, V3 fee 3000 | PEPE / WETH |

Both successful receipts call SwapRouter02 at `0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45`, include canonical WETH movements, and include WETH withdrawal events. The final native-ETH recipient and wallet net proceeds require execution traces. Reverted ancestor calls, `delegatecall`, and `callcode` must not manufacture native transfers. Wallet net changes are not a full trade explanation when unrelated actions share a transaction.

The current automatic swap proof is deliberately limited to supported V2/V3 factory checks and linked wallet input/output paths. A complex aggregator, multi-pool route, V4 operation, or another DEX may remain a transfer or unclassified interaction until the corresponding decoder and amount reconciliation are supported. An absent verified-swap label does not prove that no swap occurred.

### Explorer discovery

The public [Blockscout V2 API schema](https://github.com/blockscout/blockscout-api-v2-swagger/blob/main/swagger.yaml) documents these observed working Ethereum endpoints:

```text
GET https://eth.blockscout.com/api/v2/addresses/{address}/token-balances
GET https://eth.blockscout.com/api/v2/addresses/{address}/token-transfers?type=ERC-20&filter=from
```

Balances return an array of `{token:{address_hash,decimals,symbol,exchange_rate,...},value}`. Transfers return `{items,next_page_params}`. Transfer rows include `transaction_hash`, `block_number`, `log_index`, `timestamp`, `from.hash`, `to.hash`, `token.address_hash`, and `total.value`. Follow the returned cursor rather than inferring a page number. The legacy `tokentx` endpoint can omit log indices and therefore cannot alone establish stable event identity.

Explorer metadata and `reputation: "ok"` do not establish canonical identity. The current explorer response included a token named ETH at `0x6dcb3cb5348fb46be4ff54d5e863d119dba683f0`, with no ETH price and an arbitrary token supply. This token is neither native ETH nor canonical WETH.

## Bitcoin

The reference identifies `bc1q0mtc2f5agpkvlq6hhahmfr3hlr55kyfjhl2mnm` as a recipient and `bc1qm34lsc65zpw79lxes69zkqmk6ee3ewf0j77s3h` as the source. Public Esplora transaction data confirms 11 transactions between these addresses, with recipient outputs totaling exactly 1,827,020,000,000 satoshis, or 18,270.2 BTC, in block 973732. The block hash is `00000000000000000001332dd90244852b5f3c0178c0acf76390001496b70f23`. Address-to-organization attribution is a separate reported claim.

Read-only endpoints:

```text
GET https://mempool.space/api/address/{address}
GET https://mempool.space/api/address/{address}/txs
GET https://mempool.space/api/address/{address}/txs/chain/{last_seen_txid}
GET https://mempool.space/api/address/{address}/utxo
GET https://mempool.space/api/tx/{txid}
GET https://mempool.space/api/tx/{txid}/outspends
```

Address statistics contain confirmed and mempool funded/spent sums. Transaction inputs contain the previous output's address and value. Outputs and outspends enable UTXO lineage. Track spent outputs, change uncertainty, fees, and unconfirmed status explicitly; do not count each hop as additional stolen value. A reference BTC path or ownership label is not automatically verified by an address balance response.

## Tron, Solana, and XRPL

The live adapters cover the six candidate addresses below. [Bitquery's original investigation](https://bitquery.io/investigations/binance-hack) supplies their incident attribution. Its Solana and XRPL connection is inferred from timing and transaction structure, rather than demonstrated common control. This application retains `source-reported` attribution even when an independent chain API confirms a balance or transfer. An address entered by the reader is `user-requested` and is not assigned to the incident.

| Network | Candidate address | Reported or observed role |
| --- | --- | --- |
| Tron | `TG5iBMQPrDzJJAUM8GMVBf1hRaJ1wvzsGi` | Reported USDT receiver |
| Tron | `TPBkSjkCMn2ckrMuAP8n2J1jdjbw76bKN4` | Observed recipient of the first address's USDT transfers |
| Tron | `TSpe5HC3PRD2svJcr1YoGszhHk2mtkyZ8A` | Reported TRX holder |
| Tron | `TRBdWqHnDVSZCVGfgHdKFLQPirQcA2PRki` | Reported TRX holder |
| Solana | `AffzFDKZbyMiU11zmVBoAqD25ugpr7xoWWyRyGigBEaU` | Reported SOL receiver; incident relationship inferred |
| XRPL | `rK21t6nGLy4MNDqhvy3pGwcLFy25qgfzMx` | Reported XRP receiver; incident relationship inferred |

[TRM's incident report](https://www.trmlabs.com/resources/blog/north-korea-steals-usd-6-36-billion-from-binance-in-the-largest-hack-in-history) names ten networks. The application's five supported networks, including its separate Ethereum and Bitcoin adapters, do not cover all ten. No cross-chain ownership, bridge payout, or total stolen balance is inferred by adding these addresses' holdings.

### Application API and freshness

`GET /api/multichain` returns `{mode,fetchedAt,wallets,events,providers,warnings,attributionSource}`. It refreshes all six candidates and deduplicates the same event seen at both a sender and a recipient. The `attributionSource` object contains the report title, URL, and inference caveat.

`GET /api/multichain?chain=tron|solana|xrp&address={address}` returns the application's normalized `WalletSnapshot`: the selected wallet, balances, transaction events, outgoing counterparties, per-provider status, coverage warnings, and a cursor. To load older supported history, send the returned `cursor.next` as the `cursor` parameter alongside the same chain and address. Cursors are bound to that selection. Unknown parameters, duplicate parameters, invalid addresses, and mismatched cursors return HTTP 400.

Amounts remain exact strings. `rawAmount` preserves the integer base-unit amount and `amount` is its exact decimal rendering. This subsystem supplies no USD prices or aggregate fiat valuation. A failed balance read stays missing, rather than becoming zero. An outgoing transfer can be followed to its recipient without claiming that the recipient is controlled by the same actor. An incoming dust transfer is not a sale.

The server shares a 60-second bounded cache and deduplicates simultaneous reads. Each upstream response is limited to 2 MB and each request to seven seconds; chain adapters also impose overall work budgets. Requests use fixed HTTPS providers, reject redirects, and never accept a caller-supplied fetch URL. The route limits concurrent work and repeated requests. A cold six-wallet read took approximately 16 seconds in the successful integration check, so the client allows 30 seconds.

`mode: live` means the requested providers responded successfully for that read. It does not mean all transactions, token types, or networks are covered. `cursor.complete` concerns exhaustion of the supported endpoint's available pages. The separate warnings describe excluded transaction classes even when pagination has ended. Balance observations across networks are not one atomic cross-chain checkpoint.

### Tron

Public [TronGrid account and TRC-20 APIs](https://developers.tron.network/reference/get-trc20-transaction-info-by-account-address) responded without a key during the integration check:

```text
GET https://api.trongrid.io/v1/accounts/{address}
GET https://api.trongrid.io/v1/accounts/{address}/transactions?limit=20&only_confirmed=true&order_by=block_timestamp,desc
GET https://api.trongrid.io/v1/accounts/{address}/transactions/trc20?limit=20&only_confirmed=true&order_by=block_timestamp,desc
POST https://api.trongrid.io/walletsolidity/gettransactioninfobyid
```

Native and token histories have separate `meta.fingerprint` cursors. Each request reads at most 20 rows per history endpoint. The adapter checks account identity and Base58Check addresses, decodes successful native `TransferContract` transactions, and verifies supported token events against the confirmed receipt's emitter, Transfer topics, amount, and actual log index. TRC-10 lookalikes, unknown TRC-20 assets, and unsupported internal native transfers are outside this adapter's coverage. A transfer-list symbol alone is never asset proof.

The supported canonical tokens are [Tether USDT](https://tether.to/en/supported-protocols/) at `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t`, with six decimals, and [JustLend jUSDT](https://docs.justlend.org/developers/deployed_contracts/) at `TXJgMdjVX5dKiQaUi9QobwNxtSQaFqccvd`, with eight decimals. The jUSDT decimal count was independently checked with a read-only contract call. jUSDT represents deposit shares and is not one USDT per share; it is displayed in its own units without a substituted USDT price.

The first candidate received 612,729,468 USDT in transaction `4203af9ca1833d09c05666eafbd70d703a3811c0bdcf125106685ab75958253e`, then transferred 100 million and 200 million USDT to `TPBkSjkCMn2ckrMuAP8n2J1jdjbw76bKN4`. The outgoing hashes are `fd8061aaa787ce89d707184dbfdd436a578c7840d674505067725de727c06222` and `d40f96e23e95b7ace0ebacd3892f0a1f37555a64da69feedba73443dee4920ee`. These events do not establish the recipient's controller or a cross-chain relationship.

### Solana

The adapter calls the [official mainnet endpoint](https://beta.docs.solanalabs.com/clusters/available), `https://api.mainnet-beta.solana.com`, with `https://solana-rpc.publicnode.com` as a bounded fallback. It uses [`getBalance`](https://solana.com/docs/rpc/http/getbalance), [`getSignaturesForAddress`](https://solana.com/docs/rpc/http/getsignaturesforaddress), and [`getTransaction`](https://solana.com/docs/rpc/http/gettransaction), with `finalized` commitment. It requests 20 signatures per page, fetches parsed transactions within a bounded time budget, checks signature identity and transaction success, and continues older history with the last signature. Lamports remain exact integer values with nine decimal places for SOL. Finalized decoded transaction results have a bounded ten-minute cache to reduce repeated reads.

Only supported top-level System Program native transfers and account-funding instructions involving the inspected address become events. A readonly account mention, arbitrary memo, or token name cannot become a SOL transfer. SPL token movements, inner instructions, rent refunds, and unsupported transaction versions remain outside the indexed event coverage and are identified in warnings. A transaction-detail failure makes the page partial and keeps it retryable. The finalized balance context is not presented as a fabricated block hash or block timestamp.

### XRPL

The adapter calls `https://s2.ripple.com:51234/`, falling back to `https://s1.ripple.com:51234/` and then `https://xrplcluster.com`, all listed in the [XRPL public-server registry](https://xrpl.org/docs/tutorials/public-servers). It uses [`account_info`](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_info) and [`account_tx`](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_tx), reading validated data. It verifies the returned account, requests at most 20 history rows, and preserves the returned ledger/sequence marker for older pages. Balances and payments use drops with six decimal places for XRP.

Both adapters retain the actual successful public RPC URL in event sources and provider coverage metadata. An operator-supplied `SOLANA_RPC_URL` instead uses the public label `configured-solana-rpc`, keeping endpoint credentials private. Failed attempts are retained as sanitized fallback warnings. Calls use numeric pacing reservations, rate-limited endpoints enter a cooldown, and each RPC tries each configured provider at most once within its wallet deadline. No unresolved I/O promise is shared between requests. Public-provider fallback improves availability without guaranteeing continuous access or a full archive.

The additional-chain API retains completed observations by chain and address in D1. Its initial response uses the latest available durable snapshot or the included recorded baseline; refresh work belongs to the originating request's `waitUntil` context. Missing reads preserve each holding's original `observedAt`. A successful current zero supersedes an older positive balance, including redeemed jUSDT holdings. Finalized transfer rows remain in a bounded history union, without adding their values to a current balance or interpreting them as sale proceeds. A snapshot or retained freshness state never means that all providers succeeded at the current time.

Optional provider access is configured only on the server. `SOLANA_RPC_URL` must support finalized `getBalance`, `getSignaturesForAddress` and JSON-parsed `getTransaction` calls; this addresses the public endpoint's observed 403/429 history restrictions. `TRONGRID_API_KEY` supplies the [documented TronGrid header](https://developers.tron.network/reference/select-network). Neither credential signs transactions. A request URL cannot select a new RPC destination, and no key is serialized into exports or public source metadata.

Only validated successful native XRP Payments are decoded. The amount comes from transaction metadata's [`delivered_amount`](https://xrpl.org/docs/concepts/payment-types/partial-payments), rather than the potentially larger requested payment amount. Cross-currency paths, issued currencies, Checks, Offers, and unsupported transaction types are excluded with explicit coverage warnings. Native delivery alone does not prove a sender spent native XRP in a cross-currency payment, so those paths are not inferred as native transfers.

### Integration check

At 07:01:03 UTC on 30 October 2026, the six-wallet live check returned `mode: live`, 16 successful provider checks, and 80 deduplicated decoded transfers. These are observations from that test, not permanently current values:

| Candidate | Selected confirmed or finalized balance |
| --- | --- |
| `TG5i…zsGi` | 312,729,468 USDT |
| `TPBk…bKN4` | 9.1 TRX; 918,238.73812588 jUSDT; zero USDT |
| `TSpe…yZ8A` | 638,200,936.400485 TRX |
| `TRBd…PRki` | 32,423,078.168618 TRX |
| `Affz…BEaU` | 970,551.167951801 SOL |
| `rK21…fzMx` | 233,461,943.10005 XRP |

These holdings are not asserted to be entirely stolen. Run `node lib/multichain/test.mjs` for exact-unit, address, cursor, canonical-token, successful-transaction, Solana account-mention, and XRPL partial-payment checks. Add `--live` to run the public-provider integration check; proxy-configured environments may require `node --use-env-proxy`.

An Optimism Blockscout token-balance request for the Ethereum collector address succeeded during exploratory research. Equivalent Base and Arbitrum explorer requests were blocked during that test. Those exploratory requests did not add those networks to the production monitor. A shared EVM address or a reachable API is not a verified bridge path.

## Hyperliquid market context

`POST https://api.hyperliquid.xyz/info` with `{"type":"metaAndAssetCtxs"}` returns `[metadata,contexts]`. The [official SDK](https://github.com/hyperliquid-dex/hyperliquid-python-sdk/blob/master/hyperliquid/info.py) and [asset-context schema](https://github.com/hyperliquid-dex/hyperliquid-python-sdk/blob/master/api/info/assetctxs.yaml) document the response. Match `metadata.universe[i].name` to `contexts[i]`; values such as `markPx`, `openInterest`, `dayNtlVlm`, `funding`, and `prevDayPx` are numeric strings.

This is market context. No attacker-controlled Hyperliquid account or incident deposit was established in this research. Open interest is not hacker holdings. Funding is not proceeds. Prefix markets such as `kPEPE` use a scaled market unit, and wrapped assets need their own conversion logic. Do not use a ticker match alone to attach a dollar price to an unverified contract.

## Operational limits

The live dashboard uses `/api/stream` for server-sent snapshots with a polling fallback through `/api/live`. The current provider refresh target is 15 seconds. Heartbeats indicate an open connection; they do not indicate a transaction or a newly observed balance. Snapshot timestamps and provider status are the evidence of a data refresh. The stream reconnects periodically and does not invent price ticks or chain activity.

The implementation includes a bounded persistent snapshot and resumable Ethereum scan cursor when its database binding is available. The stored state is capped and is not an exhaustive transaction index. Request-driven serverless handlers and public WebSockets are not complete, always-on indexing. A scheduled backfill worker, complete transaction database, block-hash reconciliation, provider monitoring, and bounded reorg replay would be required to guarantee detection while no client is connected. Provider errors, page limits, incomplete trace support, or omitted asset classes must surface as partial coverage, not a clean bill of no activity.

Address inspection and transaction proof are separate operations. An explorer-indexed transfer can be displayed as source-reported before its receipt has been checked through the independent RPC pathway. A user-requested address is not thereby attributed to the incident. A verified balance establishes a balance at a checkpoint, not that the entire balance was stolen. Protocol custodians and shared pools must not be added to the incident asset total merely because they received collateral or a swap input.

The investigation distinguishes four questions: whether a chain event exists, which canonical asset it concerns, whether a protocol interaction is proven, and who controls the addresses. Solving one does not solve the others.
