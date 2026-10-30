<p align="center">
  <img src="public/images/binhack-preview.jpg" alt="BINHACK — Funboy Onchain Analysis Live Desk" width="100%" style="border-radius: 8px;">
</p>

<p align="center">
  <a href="https://binhack.funboy.eu.cc">
    <img src="https://img.shields.io/badge/Production%20Live-binhack.funboy.eu.cc-00ff66?style=flat-square&logo=cloudflare&logoColor=black" alt="Live Site">
  </a>
  <img src="https://img.shields.io/badge/React-19.2-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19">
  <img src="https://img.shields.io/badge/Next.js-16%20%2F%20Vinext-black?style=flat-square&logo=next.js&logoColor=white" alt="Next.js Vinext">
  <img src="https://img.shields.io/badge/TypeScript-5.9%20Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript Strict">
  <img src="https://img.shields.io/badge/Vite-8.0-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8">
  <img src="https://img.shields.io/badge/Runtime-Cloudflare%20workerd-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
  <img src="https://img.shields.io/badge/Tailwind-v4.2-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white" alt="Tailwind CSS">
  <img src="https://img.shields.io/badge/Database-D1%20%2F%20Drizzle%20ORM-C5F74F?style=flat-square&logo=sqlite&logoColor=black" alt="Drizzle ORM">
  <img src="https://img.shields.io/badge/Multi--Chain-ETH%20%7C%20BTC%20%7C%20SOL%20%7C%20TRX-627EEA?style=flat-square&logo=ethereum&logoColor=white" alt="Chains">
  <img src="https://img.shields.io/badge/Tests-49%2F49%20Passing-brightgreen?style=flat-square" alt="Tests">
  <img src="https://img.shields.io/badge/License-0xfunboy%20Non--Commercial-purple?style=flat-square" alt="0xfunboy License">
</p>

<h1 align="center">BINHACK · Onchain Analysis Live Desk</h1>

<p align="center">
  <b>Follow the money. Verify the story. Zero floating-point illusions.</b><br>
  <i>An independent, high-assurance multi-chain forensic terminal and live exploit-tracking station.</i>
</p>

<p align="center">
  <a href="#executive-overview"><strong>Executive Overview</strong></a> ·
  <a href="#core-capabilities">Capabilities</a> ·
  <a href="#system-architecture">Architecture</a> ·
  <a href="#data-integrity--evidence">Integrity & Math</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#zero-downtime-engine">Reliability Engine</a> ·
  <a href="#license">License</a>
</p>

---

## Executive Overview

**BINHACK (Funboy Onchain Analysis)** is a forensic-grade, multi-chain intelligence terminal engineered for real-time investigation of exploits, fund flows, flash-loan routing, and cross-chain asset movement.

Built upon a strict **"don't trust, verify"** philosophy:
- **Integer-Exact Precision:** All ERC-20 balances, token logs, and Bitcoin UTXOs are decoded into native integers without floating-point conversion artifacts.
- **Multi-Chain Real-Time Observability:** Concurrently monitors **Ethereum Mainnet, Bitcoin (Esplora UTXO trace), Solana, TronGrid, and Hyperliquid**.
- **Real-Time SSE Streaming:** Live push via Server-Sent Events (`/api/stream`) backed by bounded execution contexts and automated client-side reconnect.
- **Fail-Safe Multi-Tier Continuity:** Data never vanishes during provider outages. Evidence cascades across:
  1. Lossless bundled baseline capture (synchronous instant render).
  2. Browser local indexed checkpoint cache.
  3. Cloudflare D1 compare-and-swap (CAS) revision-protected storage.
  4. Real-time background RPC workers.

---

## System Architecture

```mermaid
flowchart TD
    subgraph DataSources["Multi-Chain Ingest Layer"]
        ETH["Ethereum RPC<br/>(dRPC / Alchemy / Infura)"]
        BTC["Bitcoin UTXO<br/>(Mempool / Blockstream Esplora)"]
        SOL["Solana JSON-RPC<br/>(Mainnet Cluster)"]
        TRX["TronGrid API<br/>(TRC-20 Transfer Events)"]
        HL["Hyperliquid<br/>(L1 Quotes & Orderbooks)"]
    end

    subgraph ForensicCore["Forensic Engine & Verification"]
        DEC["Canonical ERC-20 Decoder<br/>(Strict Integer Math)"]
        TRACE["Native Call Tracer<br/>(Aave Flash Loan & Routing)"]
        REORG["Reorg Invalidation & CAS Checkpoints"]
        FILTER["Spam / Fake-Token Quarantine"]
    end

    subgraph StorageLayer["Resilient Continuity Layer"]
        D1[("Cloudflare D1 Database<br/>(CAS Revision Guard)")]
        BASE[("Lossless Bundled Baseline<br/>(Instant Cold Boot)")]
        LCACHE[("Browser Indexed Cache<br/>(Offline Resilient)")]
    end

    subgraph Presentation["Edge & Client Interface"]
        API["Worker API & SSE Stream<br/>(/api/live & /api/stream)"]
        SUPER["Runner Supervisor & Watchdog<br/>(Auto-Recycle & Telegram Alert)"]
        UI["React 19 / Vinext Cyber-Terminal<br/>(EN · ES · IT · 中文)"]
    end

    ETH --> DEC
    ETH --> TRACE
    BTC --> DEC
    SOL --> DEC
    TRX --> DEC
    HL --> DEC

    DEC --> REORG
    TRACE --> REORG
    REORG --> FILTER

    FILTER --> D1
    FILTER --> API
    BASE -.-> API
    LCACHE -.-> UI

    API --> UI
    SUPER -.->|Monitors :8787| API
```

---

## Core Capabilities

| Module | Forensic Behavior |
|---|---|
| **Live Incident Desk** | Shared Server-Sent Events connection (`/api/stream`), adaptive polling fallback, manual refresh, provenance timestamps, and active provider coverage. |
| **Exploit & Route Tracer** | Complete chronological breakdown of Aave V3 flash loans, multi-hop routing, token mixer entry/exit points, and liquidity pool interactions. |
| **Multi-Chain Radar** | Simultaneous coverage of **Ethereum, Bitcoin, Tron, Solana, and Hyperliquid**, separating verified on-chain proofs from source-reported claims. |
| **Address Inspector** | Arbitrary address exploration across supported chains, verifiable transaction history, balance delta calculations, and counterparty clustering. |
| **Integrity-First Activity Feed** | Exact raw token quantities, transaction hashes, block receipts, zero-decimal truncation, and instant CSV forensic export. |
| **News & Intelligence Hub** | Integrated headline feeds (Aave Governance, Decrypt, CoinDesk) with keyword sentiment analysis, keyword filtering, and RSS syndicate endpoint (`/api/rss`). |
| **Terminal Aesthetics** | High-contrast dark cyber-terminal UI, CRT scanline effects, responsive layouts, full keyboard navigation, and native multilingual support (**English, Español, Italiano, 简体中文**). |

---

## Data Integrity & Math

> [!IMPORTANT]
> **Why Integer Precision Matters in On-Chain Forensics**  
> Most commercial dashboards convert 18-decimal token values using JavaScript `Number` (IEEE-754 double precision floating point). This leads to rounding errors, phantom dust balances, and false liquidation amounts.  
> **BINHACK decodes all token inputs using strict integer representation (`BigInt`) and exact fixed-point string manipulation.**

- **Quarantine of Fake Tokens:** Counterfeit tokens attempting to spoof ticker symbols (e.g., fake WETH or spoofed USDT) are quarantined by validating against canonical contract bytecode and verified contract deployments.
- **Trace Demixing:** Native internal calls filter out `DELEGATECALL` contexts, reverted child operations, and self-transfers to prevent inflated volume calculations.
- **Reorg Resilience:** Storage operations utilize monotonic revision IDs with Compare-And-Swap (CAS). If a chain reorganization occurs, the engine rewinds to the canonical checkpoint without corrupting prior historical truth.

---

## Zero-Downtime Reliability Engine

To meet enterprise 24/7 uptime requirements in high-throughput streaming environments, BINHACK deploys a multi-tier resilience architecture:

1. **Active Runner Supervisor ([`binhack-runner.sh`](scripts/binhack-runner.sh)):**
   Wraps the underlying Node.js / `workerd` runtime with `NODE_OPTIONS="--max-old-space-size=4096"` and actively probes local HTTP availability every 5 seconds. If child worker processes terminate or port 8787 freezes, the runner exits with code 1, triggering an instant systemd restart in under 2 seconds.
2. **Proactive Memory De-accumulation (`RuntimeMaxSec=6h`):**
   Server-Sent Events and high-frequency live state computation can gradually grow V8 heap over multi-day periods. Systemd gracefully recycles the worker unit every 6 hours during low activity in < 1.8s, resetting V8 heap to 0 MB.
3. **Decoupled Cloudflare Ingress:**
   The Cloudflare Tunnel (`binhack-cloudflared.service`) is bound via `Wants=` rather than `Requires=`. Edge TLS tunnels remain connected to Cloudflare POPs during origin worker micro-reloads.
4. **Autonomous External Watchdog ([`binhack-watchdog.sh`](scripts/binhack-watchdog.sh)):**
   An independent systemd timer tests endpoint responsiveness every 30 seconds. On unexpected failure, it issues an immediate unit restart and dispatches an alert payload to Telegram administrator channels via the local Bot API.

---

## Quickstart

### Prerequisites
- **Node.js** `>= 22.13.0` (LTS recommended)
- **pnpm** `>= 10.0.0` or **corepack**

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/0xfunboy/binhack.git
cd binhack

# 2. Install dependencies
pnpm install

# 3. Build the application
pnpm build

# 4. Run test suites (49 passing tests)
pnpm test

# 5. Start the local server
pnpm start
```

Open your browser at `http://127.0.0.1:8787`.

### Development Mode

For live code development with HMR (Hot Module Replacement):

```bash
pnpm dev
```

---

## Environment Variables

Copy the template file to configure optional provider keys:

```bash
cp .env.example .dev.vars
```

| Variable | Default | Purpose |
|---|---|---|
| `ETHEREUM_RPC_URL` | Public dRPC fallback | Custom Ethereum mainnet JSON-RPC endpoint. |
| `ALCHEMY_API_KEY` | *(Optional)* | Alchemy key for historical log searches and trace lookups. |
| `SOLANA_RPC_URL` | Public mainnet cluster | Solana mainnet RPC endpoint. |
| `TRONGRID_API_KEY` | *(Optional)* | TronGrid quota API key for high-frequency TRC-20 checks. |
| `FUNBOY_D1_BINDING` | `DB` | D1 database binding name in Cloudflare Worker. |

*Note: The application includes full synthetic fallback baseline data and functions with 100% feature parity even with zero external API keys.*

---

## Test Suite & Verification

The codebase includes an extensive suite of 49 automated tests covering integer math, contract decoding, reorg rewind, and evidence consistency:

```bash
$ pnpm test

> funboy-onchain-analysis@2.1.0 test
> node tests/run-live-tests.mjs && node tests/integrity.mjs

✔ canonical ERC20 decoding preserves integer precision (1.47ms)
✔ fake ETH emitting contract remains unrecognized (0.42ms)
✔ native traces exclude delegatecall and reverted ancestors (0.64ms)
✔ multicall ABI handles failed entries (1.45ms)
✔ D1 first-writer race fails explicitly with CAS (2.84ms)
✔ five-hop ETH route preserves exact hashes and integer amounts (0.23ms)
✔ all four languages expose identical labels and fact-checks (1.44ms)
...
ℹ tests 49 · pass 49 · fail 0 · duration_ms 901ms
```

---

## License

This software is released under the **0xfunboy Non-Commercial License**.  
See the complete terms in [LICENSE.md](LICENSE.md).

- **Non-Commercial Use:** Free for education, personal research, hobbyists, security researchers, and non-profit forensics.
- **Commercial Use:** Requires prior written consent from **0xfunboy**.

---

<p align="center">
  <b>BINHACK · Funboy Onchain Analysis Live Desk</b><br>
  Authored & Maintained by <a href="https://github.com/0xfunboy">0xfunboy</a>
</p>
