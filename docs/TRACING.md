# Fund tracing and Aave reads

## What is implemented

The application has read-only, server-side API routes. It never requests a wallet signature, private key, approval or transaction. Ethereum mainnet is the implemented tracing network. The narrative can discuss other networks, but the graph never invents a bridge continuation.

The default incident seed is `0x8d53903625b8e839b9df4bd28b0efb1cd6b8639a`, identified in the incident response linked from the Aave governance forum. Its two Aave borrows were routed through the WETH gateway: the pool sent WETH to the gateway, which unwrapped it and delivered native ETH to the borrower. Looking only for outgoing WETH transfers from the borrower would miss this route.

The borrower had already received 3,552 ETH before it received approximately 19,762.413 ETH from the two borrows. Its subsequent 23,314.5 ETH transfer mixed those sources. Downstream edges are **observed transfers**, not a claim that every wei in each output belongs to the original Aave proceeds. Node membership does not prove common ownership. Repeated hops are never summed as additional stolen or recovered value.

## Server configuration

No secret is needed to run the historical case study or the explorer fallback. Optional environment variables are server-only:

| Variable | Purpose |
| --- | --- |
| `ETHEREUM_RPC_URL` | Ethereum mainnet HTTPS JSON-RPC endpoint. Enables live Aave reads, canonical logs, and native traces if the provider supports `trace_filter`. |
| `ALCHEMY_API_KEY` | Optional Alchemy Ethereum endpoint and Transfers API for outgoing external and internal ETH transfers. Overrides the default public RPC if no `ETHEREUM_RPC_URL` is set. |

The default JSON-RPC endpoint is `https://ethereum-rpc.publicnode.com`. Without a configured user provider, a transient rate limit/network error or an unsupported native trace method can switch the transport to `https://eth.drpc.org`, an endpoint documented by dRPC. The replacement must report Ethereum chain ID 1 and, once a checkpoint is pinned, return its exact block hash before any reads continue. A user-configured endpoint is retried in place and never silently replaced. API keys belong in hosting environment/secrets settings; do not prefix them with `NEXT_PUBLIC_`, commit them or enter them into a browser URL. No Etherscan API key is used.

Each RPC operation has at most two attempts. Transient HTTP 429/502/503/504 or transport failures can receive one short retry, with Retry-After capped at one second. The total RPC budget counts attempts and failover validation reads, and a 22-second transport deadline includes waiting and network time. Account and timestamp reads use at most two concurrent requests. Rate-limit errors never trigger recursive log-window splitting; only explicit result-size or block-range errors do. An unsupported finalized block tag can use the explicitly labeled confirmation fallback, while a rate limit cannot trigger extra head reads.

Blockscout requests also have at most two attempts for transient failures, sharing the trace's deadline. HTTP/rate-limit codes remain visible in coverage warnings. An access-denied response is not repeatedly retried or treated as an empty history. Public endpoints remain subject to provider availability; bounded failover is not a provider SLA.

Native transfers fall back to the public Ethereum Blockscout legacy account API. This is an indexer, not an independent canonical-chain proof. Its partial-indexing status is preserved as a coverage warning. When the RPC is unavailable, the API marks the result `degraded` and `explorer-unverified`; it never substitutes a made-up chain head or health factor. The `block.number` in that fallback is the query ceiling, **not a measured chain tip**.

## API

### GET `/api/status`

Reports provider reachability, chain ID, the checkpoint block, and available capabilities. It checks `eth_chainId` before trusting Ethereum results. A configured endpoint returning another chain is rejected.

### GET `/api/aave?address=0x...&fromBlock=26300930&toBlock=26302929`

Returns `mode`, `address`, `chainId`, `asOf`, `block`, `position`, `blacklist`, `reserves`, `events`, `coverage`, `warnings` and source references.

`block` is the checkpoint of the **current position**, not necessarily the event interval. All account, reserve and blacklist reads use the same block number. The event interval is separately recorded in `coverage`.

The account response uses `getUserAccountData`: collateral, debt and available borrowing values are USD base units with 8 decimals; liquidation threshold and LTV are basis points; health factor has 18 decimals. Raw integer fields are preserved. A zero-debt position has `healthFactor: null` to represent no finite liquidation ratio, rather than presenting a huge uint256 as a realistic number.

The API separately checks:

1. Tether `isBlackListed(borrower)`.
2. Tether `isBlackListed(aUSDT reserve custodian)`.
3. Aave USDT and WETH reserve `frozen` and `paused` flags.

A borrower blacklist does not by itself establish that the USDT held by the reserve custodian is blacklisted. Aave reserve freezing and token-issuer blacklisting are different controls. The API does not promise that a position can be liquidated merely because one read succeeds; successful execution still depends on the protocol and token state at that time.

Event decoding covers Supply, Borrow, Repay, Withdraw and LiquidationCall for USDT, USDC and WETH. Unknown tokens are excluded because the API does not guess their decimals. Removed logs are excluded. Each event retains its transaction hash, log index and block hash. In Borrow events, `onBehalfOf` is the debt owner and the non-indexed `user` is the asset recipient, which can be the gateway.

### GET `/api/trace?address=0x...&fromBlock=26300942&toBlock=26302941&depth=2`

Returns `nodes`, `edges`, coverage and explicit interpretation notes. Every edge includes exact decimal and raw integer amounts, asset, sender, recipient, transaction hash, block number, source type and a timestamp when available. Provenance values distinguish canonical RPC logs, provider traces, Alchemy results and Blockscout indexed records.

For the most recent 1,000 finalized blocks, pass `recent=1` and omit `fromBlock`/`toBlock`. This also overrides the known borrower's historical default. If the current block cannot be obtained, a recent-window request fails explicitly instead of silently querying a historical interval.

The engine follows outgoing WETH Transfer/Withdrawal logs and native ETH movements. It tries Alchemy when configured, then `trace_filter` when available, then the Blockscout account and internal-transaction APIs. Standard `eth_getLogs` cannot find all internal native ETH movements. That limitation is never concealed.

Expansion is chronological: pre-receipt transfers from a recipient cannot be used as downstream edges. Same-block order must be established by transaction indexes; otherwise those ambiguous edges are excluded with a warning. Known infrastructure contracts are terminal graph nodes, rather than being expanded into unrelated protocol-wide traffic.

The default maximum is 2,000 inclusive blocks per request, 1-3 hops, 18 nodes and 180 edges. An application-side time budget stops further expansion. Public-provider limits can reduce these further. Aave log queries split adaptively when providers reject broad block ranges. The RPC request budget is 55 calls per operation. Native explorer requests use at most two pages of 100 records per address and category. Hitting any cap is disclosed, not interpreted as the end of the trail.

`coverage.nextFromBlock` pages the **same seed** into the next block interval. It is issued only when `windowComplete` is true. A provider failure, indexing gap or application cap sets `nextFromBlock` to null and `retryFromBlock` to the current start, preventing missing evidence from being skipped. Narrow the range or retry that interval. This is not a persistent multi-address indexer. To continue a newly found address beyond the current interval, query that address explicitly from its receipt block. A full unattended investigation would need durable cursor storage, a queue, provider entitlements and a review process for bridge/service labels; none is silently assumed here.

### GET `/api/feed`

Fetches only the fixed public reference tracker endpoint and validates a limited set of fields. It is not an arbitrary URL proxy. Returns `mode: reference-live` when the reference API responds, or `mode: snapshot` with a saved fallback. Returned `data` contains `history`, `stack`, `wallets`, `updated` and `partial`.

This feed's classifications are third-party claims. Fetch time is distinct from observation time. The upstream `updated` field has a time of day without a date or timezone; the application must not present it as a known ISO observation timestamp. Saved fallback data records its capture time and leaves `observedAt` null. Prices are upstream observations, not independent real-time price quotes. A value named `stolen` is inherited from the reference schema and remains attributed to that source.

## Reorgs, caching and limits

RPC reads prefer the `finalized` block tag. If that is unsupported, the checkpoint is latest minus 12 blocks, explicitly labeled `confirmations-12`, which is not equivalent to consensus finality. The account endpoint rechecks the pinned block hash after reads. Consumers polling transfers should re-query an overlapping range and deduplicate by transaction hash plus log/trace identity. Explorer-only edges cannot independently prove canonical inclusion.

Successful API responses have a 20-second in-process cache and concurrent identical requests coalesce. Limits are 18 uncached requests per minute per edge-provided client IP and four active operations per worker isolate. These are resource guards, not a globally coordinated rate-limit service. A large public deployment should add host-level rate limits and a shared cache. The app never logs credential-bearing provider URLs or echoes raw provider errors. Credentials are not returned by `/api/status`.

## Validation

Run:

```sh
node tests/run-trace-tests.mjs
npx tsc --noEmit
```

The fixture tests check uint256 precision, borrower/gateway distinction, removed and unrelated logs, zero-debt health-factor behavior, independent freeze/pause flags, inclusive pagination, failed-window cursor safety, exclusion of reverted transfers and delegatecall values, chronological graph expansion, wrong-chain rejection, duplicate-query cache safety and credential-safe provider errors. They do not simulate a live-provider SLA.

An optional public-provider integration check is available as `node tests/check-live-providers.mjs`. In environments whose outbound networking requires HTTP_PROXY/HTTPS_PROXY, Node 24 can use `node --use-env-proxy tests/check-live-providers.mjs`. This flag is for the local diagnostic process, not the Cloudflare Worker.

The historical live verification captured during development is timestamped and recorded in the research artifacts. It must remain labeled as a checkpoint, not silently become the application's current live state.

## Primary implementation references

- [Aave DAO address book](https://github.com/aave-dao/aave-address-book/blob/main/src/AaveV3Ethereum.sol)
- [Aave Pool interface and events](https://github.com/aave-dao/aave-v3-origin/blob/main/src/contracts/interfaces/IPool.sol)
- [Aave V3 Pool documentation](https://www.aave.com/docs/aave-v3/smart-contracts/pool)
- [Ethereum JSON-RPC specification](https://ethereum.org/developers/docs/apis/json-rpc/)
- [Alchemy Transfers API](https://www.alchemy.com/docs/data/transfers-api/transfers-endpoints/alchemy-get-asset-transfers)
- [PublicNode Ethereum endpoint](https://ethereum.publicnode.com/)
- [dRPC public Ethereum endpoint](https://drpc.org/docs/ethereum-api)
- [dRPC public rate limits](https://drpc.org/docs/howitworks/ratelimiting)
- [Blockscout account API](https://docs.blockscout.com/devs/apis/rpc/account)
- [Incident response published in Aave governance](https://governance.aave.com/t/binance-hot-wallet-exploit-aaves-response/25954)
