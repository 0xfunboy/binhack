# funboy onchain analysis
## Binance security incident: verified Aave borrowing and onward ETH route

**Incident date:** 29 October 2026  
**Research date:** 30 October 2026  
**Time convention:** UTC throughout  
**Scope:** the documented Ethereum Aave position and its observed onward transfer path

## Findings

The attacker-linked address supplied **60,000,000 USDT** to Aave V3 Ethereum Core and borrowed **19,762.412971223783227507 WETH**. An Aave gateway unwrapped the borrowed WETH and delivered the matching native ETH amounts. Two decoded Borrow events and the associated internal ETH transfers establish this sequence.

A later contract-state check establishes a crucial distinction: **the borrower was on the USDT blacklist, while the actual aUSDT collateral custodian was not**. The sampled Aave position had a health factor above one. The evidence therefore does not support the viral claim that Aave was left with billions of frozen, unusable collateral.

The original borrowed amount must remain separate from downstream transfer totals. Funds from several origins were combined before and after the first outgoing transfer. A path through wallets is observable; exclusive attribution of every downstream ETH unit to the Aave loan is not.

## 1. Incident-wide figures and their provenance

[Binance's official update](https://www.binance.com/en/support/announcement/detail/c5a8729a97ac486d963784d96c5642d7) estimates approximately **$6.3 billion impacted** and **$3 billion frozen**. Its preliminary investigation points to a compromised DevOps laptop and service container, while reporting no evidence of a wallet private-key leak. These remain official preliminary findings, not independently established conclusions about the complete attack mechanism.

An [earlier official Binance account update](https://www.binance.com/en/square/post/382647329160178) reported **1.567 billion USDT** and **823 million USDC** frozen. Those amounts are components of an earlier snapshot. Adding them to the later aggregate frozen total would count overlapping assets twice.

[TRM Labs](https://www.trmlabs.com/resources/blog/north-korea-steals-usd-6-36-billion-from-binance-in-the-largest-hack-in-history) estimates $6.36 billion across ten chains and attributes the incident to TraderTraitor. This report preserves that attribution as TRM's assessment. Transaction links do not independently establish a human actor's identity.

## 2. Evidence levels

| Level | What the evidence establishes | Relevant examples |
|---|---|---|
| Observed contract state | Values returned at an identified Ethereum block | Health factor, borrower blacklist, custodian blacklist, reserve flags |
| Observed transaction | A successful recorded movement or protocol event | Supply calls, Borrow events, native ETH transfers |
| Primary statement | What an organization or protocol risk provider reported | Binance estimates; LlamaRisk response |
| Sourced attribution | A label or actor assessment assigned by a source | Explorer exploiter labels; TRM attribution |
| Analytical interpretation | A conclusion drawn from stated observations and assumptions | Mixed balances prevent exclusive attribution |
| Unverified claim | A proposition not established by the available evidence | Billions of frozen collateral left on Aave |

A transaction is evidence of movement. It does not, by itself, prove that both addresses have the same controller, that a deposit was sold, or that a cross-chain destination has been resolved.

## 3. Aave counterparties

| Role | Ethereum address |
|---|---|
| Borrower | `0x8d53903625b8e839b9df4bd28b0efb1cd6b8639a` |
| Aave V3 Ethereum Core Pool | `0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2` |
| Gateway used for native ETH delivery | `0xd01607c3c5ecaba394d8be377a08590149325722` |
| USDT token | `0xdac17f958d2ee523a2206206994597c13d831ec7` |
| aUSDT collateral custodian | `0x23878914efe38d27c4d67ab83ed1b93a74d4086a` |
| WETH token | `0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2` |

[Etherscan's borrower address page](https://etherscan.io/address/0x8d53903625b8e839b9df4bd28b0efb1cd6b8639a) carries an exploiter label. The [primary Aave incident response](https://governance.aave.com/t/binance-hot-wallet-exploit-aaves-response/25954) links the same address. Its 01:00 UTC update described an overcollateralized position with normal liquidation and no supplier risk at that checkpoint. This historical assessment is not a guarantee about later conditions.

## 4. Verified supply and borrowing

| UTC, 29 October | Operation | Exact amount | Block | Transaction |
|---|---|---:|---:|---|
| 20:57:59 | Supply | 10,000,000 USDT | 26300936 | [0x420e74015336a44f3056c00bf5a1313889a7f6ed30a053ad59832d4a4a1f14eb](https://etherscan.io/tx/0x420e74015336a44f3056c00bf5a1313889a7f6ed30a053ad59832d4a4a1f14eb) |
| 20:59:11 | Borrow | 3,271.426165557510562375 WETH | 26300942 | [0x01b3406c2bcf1b9206c38dce48a9a98f9fb988438cc971f374ea5ed982e2d870](https://etherscan.io/tx/0x01b3406c2bcf1b9206c38dce48a9a98f9fb988438cc971f374ea5ed982e2d870) |
| 21:00:11 | Supply | 50,000,000 USDT | 26300947 | [0x65bd82f19985a569ef87b3926dd5f2247ba7bd06640141060f1b2d9ddedec3f6](https://etherscan.io/tx/0x65bd82f19985a569ef87b3926dd5f2247ba7bd06640141060f1b2d9ddedec3f6) |
| 21:00:59 | Borrow | 16,490.986805666272665132 WETH | 26300951 | [0xa85ad4807b33ad63ba2b2ffbac63d913285eefe44d7e56495a4856e6374d9d5f](https://etherscan.io/tx/0xa85ad4807b33ad63ba2b2ffbac63d913285eefe44d7e56495a4856e6374d9d5f) |

Both Borrow events identify WETH as the reserve and the borrower in `onBehalfOf`. The gateway is the event's `user`; the interest-rate mode is `2`. Native ETH internal transfers in the same transactions match the exact borrowed amounts. This establishes the relationship between the WETH debt and the native asset delivered to the wallet.

The exact borrowed total in 18-decimal raw units is:

```text
19762412971223783227507
```

Interest accrued after borrowing changes current debt. The original borrowed principal is therefore a different metric from the live outstanding debt.

## 5. Contract-state checkpoint

The application backend verified these values through `eth_call` at **finalized block 26303423**, timestamp **30 October 2026, 05:17:11 UTC**. Retrieval occurred at 05:32:32 UTC through `https://ethereum-rpc.publicnode.com`.

Block hash: `0x9e6e6ccfccc20eeca6536dd5eb03cbe55312fcb51845448824fa5e8f19f04d2c`.

[Inspect the checkpoint block](https://etherscan.io/block/26303423).

| Check | Result at the sampled block |
|---|---:|
| Collateral value from account data | $59,936,323.6037565 |
| Debt value from account data | $44,288,748.23756235 |
| Health factor | 1.055580351021977889 |
| Weighted liquidation threshold | 78% |
| Account loan-to-value parameter | 0% |
| USDT borrower blacklist | `true` |
| USDT aToken custodian blacklist | `false` |
| USDT reserve frozen / paused | `true` / `false` |
| WETH reserve frozen / paused | `true` / `false` |

The zero loan-to-value parameter is not a zero debt balance or debt cancellation. Reserve parameters, existing account debt and liquidation thresholds are separate fields.

This checkpoint directly contradicts the assumption that blacklisting the borrower necessarily froze the underlying USDT held by Aave's custodian. It also demonstrates why a current-state panel must show its block and successful retrieval time. A saved checkpoint must not be relabelled live merely because the page is open.

## 6. Five observed onward transfers

The following values are the **entire observed transfers**. They must not be labelled exclusively Aave-origin ETH.

| UTC, 29 October | From | To | ETH transferred | Transaction |
|---|---|---|---:|---|
| 21:02:35 | `0x8d53903625b8e839b9df4bd28b0efb1cd6b8639a` | `0x77edef23fbd05921c26fe29fcc3a65e14d2ac3eb` | 23,314.5 | [0x9e776556cf486ec516e12eeaf38fbd4ddd820f3f7e19cb999f9465a14c0c4673](https://etherscan.io/tx/0x9e776556cf486ec516e12eeaf38fbd4ddd820f3f7e19cb999f9465a14c0c4673) |
| 21:07:35 | `0x77edef23fbd05921c26fe29fcc3a65e14d2ac3eb` | `0x7aa4d3029e4c6a8e916300014ad95b6d6c03bfd1` | 41,397.81 | [0x1171d7baec803ba6b62efb979e49e9dc6183235060af54570a7630e54737ceea](https://etherscan.io/tx/0x1171d7baec803ba6b62efb979e49e9dc6183235060af54570a7630e54737ceea) |
| 21:11:59 | `0x7aa4d3029e4c6a8e916300014ad95b6d6c03bfd1` | `0xccbef95633adb5cd2b5038db5a38d77e726ca263` | 57,891.85 | [0x6d7e5cde8cc83e22052eec4dd2aa4239f8f97af0630a7bc34a2f9d8ffd991996](https://etherscan.io/tx/0x6d7e5cde8cc83e22052eec4dd2aa4239f8f97af0630a7bc34a2f9d8ffd991996) |
| 21:16:47 | `0xccbef95633adb5cd2b5038db5a38d77e726ca263` | `0xb171ca86f82070282138352ff7111b494060c8c3` | 57,891.8 | [0x3ccb1b3b05611a5c588e32deffbbb553650a97def0e9d129540cfd9fe68e2c5a](https://etherscan.io/tx/0x3ccb1b3b05611a5c588e32deffbbb553650a97def0e9d129540cfd9fe68e2c5a) |
| 21:35:59 | `0xb171ca86f82070282138352ff7111b494060c8c3` | `0x897c80d1a9729e94460e2bd93178bd5215158df3` | 57,891.771307358431789637 | [0x2552fea8c4e4e9e9251ef4ec82ea8cfc214feda8c21e77f4ce07779b1d561fb1](https://etherscan.io/tx/0x2552fea8c4e4e9e9251ef4ec82ea8cfc214feda8c21e77f4ce07779b1d561fb1) |

### Why the values increase

Before borrowing, the borrower had received **3,552 ETH** in [transaction 0x121cd104644b775c8a8c990c5871f79872cf7ebc5f03b93d3a8562f2c48262b2](https://etherscan.io/tx/0x121cd104644b775c8a8c990c5871f79872cf7ebc5f03b93d3a8562f2c48262b2), plus **0.3 ETH** in [transaction 0x5cbf84daa39fc1a31167196c97232326d567db09d11e134559d5b37b88de6f42](https://etherscan.io/tx/0x5cbf84daa39fc1a31167196c97232326d567db09d11e134559d5b37b88de6f42). Gas expenditure and the remaining wallet balance also matter. The first transfer is therefore not exactly “borrow total plus 3,552 ETH.”

Other incoming proceeds enlarge later transfers. The final route address subsequently received **17,584 ETH** and **2,939.48 ETH** from `0x42cdf00c85005630cc8605731b9364f712077810`, in transactions [0x1ef5fae0b671cb2727238df3b51a376d4bb944352a0fad1402b930166e09699c](https://etherscan.io/tx/0x1ef5fae0b671cb2727238df3b51a376d4bb944352a0fad1402b930166e09699c) and [0x654cb44f9b09321cc86fab010323473b33da2e5a8f6d362ba0d751ee8c158dd2](https://etherscan.io/tx/0x654cb44f9b09321cc86fab010323473b33da2e5a8f6d362ba0d751ee8c158dd2).

The selected path is not a complete balance reconciliation. It proves these transactions occurred, while avoiding an unsupported claim that every incoming amount, fee, residual balance or dust transfer has been accounted for.

### No double counting

The original borrowed amount is approximately **19,762.41 ETH**, counted once. Adding the five forward transfers would measure repeated movement of overlapping balances and unrelated proceeds. It would not measure the amount borrowed, total theft, recovered funds or unique funds traced.

Assigning a downstream share to the originating loan would require an explicit accounting convention such as proportional attribution, FIFO or a bounded maximum. Such a convention would be an analytical assumption, not a property written into Ethereum's fungible account balances.

## 7. Freeze and liquidation mechanics

A USDT issuer blacklist applies to addresses under the token contract's rules. An Aave reserve freeze is a protocol configuration flag. A full pause is another protocol state. The checkpoint shows why these must be displayed separately.

[Aave's tokenization documentation](https://www.aave.com/docs/aave-v3/smart-contracts/tokenization) describes the custody and transfer role of aToken contracts. The borrower holding a receipt token is not equivalent to the borrower retaining the underlying USDT in the same address.

A loan that remains unpaid is not automatically bad debt. [Aave's liquidation documentation](https://aave.com/help/borrowing/liquidations) defines health factor as collateral value multiplied by its weighted liquidation threshold, divided by debt value. Below one, the position can become liquidatable. The distinction between debt, liquidatable debt and unrecoverable debt must remain explicit.

With USDT collateral and WETH debt, an ETH price increase raises the dollar value of the debt and lowers health factor, all else equal. Interest, oracle values, collateral balances and protocol parameters also change the calculation. An interactive scenario is an illustration under stated assumptions, not a forecast or a substitute for the contract read.

## 8. Coverage, freshness and reproducibility

The normalized case data in `lib/data/evidence.json` preserves the source links, exact transaction identifiers and raw integer amounts. UI numbers are rounded for readability. The English, Spanish, Italian and Simplified Chinese research copy keeps the same timeline order and source identifiers.

The user-supplied reference tracker is a secondary discovery aid. Its captured response carried a nonzero partial-data flag and a time-of-day update string without a date or timezone. That response cannot establish complete coverage or a reliable upstream UTC timestamp. A failed query must display a provider error or stale state, rather than silently becoming a zero balance.

The verified route covers Ethereum mainnet. Deposits into exchanges, bridges or other services require additional evidence before calling them sales, freezes or resolved cross-chain transfers. Absence of a movement from a bounded indexer response is not proof of permanent inactivity.

The investigation is read-only. It requires no wallet connection, signatures, token approvals or funds movement. Generated visual assets serve the interface and do not constitute transaction evidence.

## 9. Confirmed reference-feed contamination

The captured third-party feed contains a row describing **23,314.5 ETH** sent from the documented borrower to `0x77ef143ce632ae5964055a9f8c4c3304362ac3eb` at 05:08:47 UTC on 30 October. This lookalike address differs from the verified original recipient, `0x77edef23fbd05921c26fe29fcc3a65e14d2ac3eb`.

Direct RPC inspection of [transaction 0x31d59cf7f68a29bb531c3833f7badfa046b810a738c5e69b3efc2ec5b42c1137](https://etherscan.io/tx/0x31d59cf7f68a29bb531c3833f7badfa046b810a738c5e69b3efc2ec5b42c1137) established:

- The transaction sender is `0x80d04079ffc53eb14edbeeb37279d126f45552df`; its top-level native ETH value is zero.
- The matching borrower-to-lookalike entry is an ERC-20 `Transfer` event at log index `0x4c4`.
- Its emitting contract is `0x0923a3c1c705cd1ecda3d5c4e8c91d395d02f4db`, which is neither canonical WETH nor the native ETH asset.
- The row therefore cannot use that event as evidence of the claimed native ETH transfer. A zero top-level value alone would not rule out internal ETH movement, but this token log does not establish such movement.

The same feed transaction is reused for other reported movements toward lookalike recipients. This pattern is consistent with address-poisoning activity; that interpretation remains separate from the directly observed contract and log identities.

The v2 live ledger includes visibly labeled source-reported observations alongside independently verified rows. Its chain-evidence-only filter excludes source-only claims. Verified metrics and swap evidence exclude unverified reference claims; charts that include reported observations identify that scope. Known spoof claims are quarantined, and reference labels do not establish authoritative totals or ownership. A token symbol, familiar amount, matching sender topic or repeated transaction hash is insufficient validation. Verify the emitting contract for token movements and actual native-transfer evidence for ETH.
