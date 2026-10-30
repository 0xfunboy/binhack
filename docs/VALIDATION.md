# Validation record · Live desk v2

Validation date: 30 October 2026. Each integration observation below is a dated test result, not a permanently current counter. The Aave research checkpoint remains a separate finalized historical observation at Ethereum block 26,303,423, 05:17:11 UTC.

## Automated verification

The final application was checked with TypeScript and the following meaningful fixtures:

- Existing Ethereum/Aave tracing: 24 passed, including exact uint256 amounts, gateway/debt-owner decoding, successful native call paths, pagination gaps, retries and pinned-block failover.
- New live-engine and persistence fixtures: 25 passed. Coverage includes revision-based concurrent-writer rejection, legitimate reorg rewinds, failed-load retries without replacement writes, full persisted-event validation, chronological retention and a round-trip of the actual captured state, plus canonical token emitters, spoof-native-ETH rejection, complete trace ancestry, registered-pool swap linkage, same-transaction unrelated payments, Multicall failure handling, exact BTC outputs, scoped cursors and provider selection.
- Historical evidence and four-language integrity: 9 passed.
- News parser/service: fixed host allowlists, XML entity rejection, plain-text headlines, URL/date handling, deduplication, query validation, RSS escaping, degraded sources and cache reuse passed.
- Multichain adapters: exact units, Tron address checksums, native/TRC10 distinction, canonical receipt emitters, failed execution, Solana readonly/spoof-program exclusion, XRP delivered amounts, cross-currency exclusion and cursor binding passed.

Run the commands in the README to reproduce deterministic checks. Public-provider integrations are intentionally separate and can fail when a service is unavailable.

## Public-provider integration

### Core Ethereum snapshot

The direct live integration at 06:56:59 UTC used Ethereum block **26,303,921**. It returned a complete current scan window, 32 independently read native/canonical wallet balances, 65 source-reported assets, 1,320 source-reported rows and 12 verified rows. The verified row count includes five explicitly dated historical route events. It is not twelve new transactions in that refresh.

Two researched swaps were independently reconciled against an official Uniswap V3 factory, canonical token transfers, WETH withdrawal and successful native traces:

| Transaction | Checked path |
| --- | --- |
| `0x03ff245f6f3404bc7f2966c1ee1964d9919537713d856c9207ea479e904ce080` | 3,082,935.80945595 WLD to 491.353476110838785623 ETH |
| `0xd61937b3ee1f614b8948294191b249940ebc83779dc63abbd52ff7a22d9400ac` | 91,165,466,610.239038961933476072 PEPE to 166.659437264432847731 ETH |

A source claim in transaction `0x4b1b80fd6d0210f2191b04bafdf8962bf8e4be195d0df18e5aac34291fda5b4a` was quarantined as `FAKE_NATIVE_ETH_ERC20_LOG`. Source USD estimates are not realized sale proceeds.

### Arbitrary-address inspection

The Ethereum collector inspection returned 31 holdings, including 25 independently checked canonical holdings, 117 indexed history rows and 14 frontier entries. Blockscout reported partial internal indexing, so the response correctly remained degraded and retained the affected page for retry.

The Bitcoin root inspection returned 22 exact output rows, 11 outgoing frontier entries and a confirmed zero balance. Its current history page was complete. Multi-input attribution is not invented, and the root's zero balance does not imply that the downstream route is empty.

### Additional networks

At 07:01:03 UTC the Tron/Solana/XRP overview returned live observations for six source-attributed wallets, 16 successful provider checks and 80 decoded transfer rows. The cold check took approximately 16 seconds.

Canonical Tron USDT and jUSDT are distinct assets. The jUSDT balance is expressed in deposit-share units without equating it to USDT. Solana covers supported successful native System transfers, and XRPL covers validated native Payments using the delivered amount. Dust, unsolicited transfers and address mentions do not establish a sale or shared ownership.

### RSS

All three configured publishers responded during the direct check at 06:41:05 UTC. The incident filter returned 11 headlines. Aave governance is a community forum and is not treated as a feed of exclusively official statements. Only headlines, original URLs, publisher and publication timestamps are exposed.

## Browser acceptance

The managed local preview was inspected at desktop width and in a real 390 by 844 CSS-pixel iframe viewport.

- English, Spanish, Italian and Simplified Chinese UI rendered correctly.
- Pause stopped the live controls; resume reconnected the shared transport.
- Global asset search populated the live ledger and returned matching PEPE observations.
- Chain-evidence-only filtering selected the five available historical proof rows in the preview.
- Browser CSV download contained five rows and preserved exact integer base units and 18-decimal metadata; the first raw amount was `57891771307358431789637`.
- Explorer chain switching changed the graph and selected wallet context; zoom advanced from 100% to 120%.
- A Bitcoin address was added to the local watchlist, a transaction detail opened, and Escape closed the dialog.
- Chinese mobile home and explorer retained their controls and readable single-column layout. The inspected explorer document had equal client and scroll widths of 384 CSS pixels inside the 390-pixel frame, with no page-level horizontal overflow.
- No application-origin JavaScript error appeared in the inspected console. Unrelated browser-extension metadata errors were excluded.

Some local preview reads retained explicit historical/unavailable states. Production acceptance identified and corrected a Workers-specific redirect-mode incompatibility in the RSS and multichain fetch adapters. They now use manual redirect handling and reject 3xx responses explicitly; regression fixtures cover that runtime boundary. Successful direct integration checks do not by themselves prove deployed availability. Deployment acceptance separately probes the published origin, streaming route and persistent checkpoint, with its results recorded in the release evidence included in the deliverable.

## Evidence interpretation

The implementation separates chain-event existence, canonical asset identity, protocol behavior and address ownership. The default live feed includes attributed source observations with visible badges; its verified-only filter excludes them. The original nine-event Aave ledger remains in the historical detail section.

No test proves exhaustive all-chain capture, complete exchange ownership, a cross-chain payout match or uninterrupted indexing while no client is connected. Provider errors and incomplete cursor windows remain visible. A current transfer is not automatically a sale, and graph hops are not additive stolen value.
