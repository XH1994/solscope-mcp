# SolScope MCP — AI-Powered Solana Token Research & Risk Radar

> Built by **[@XH1994_sol](https://x.com/XH1994_sol)** (`github.com/xh1994`) during **Superteam Vietnam — Build Station: Winter Challenge** (*Liveshop: Build an AI-Powered Token Research Agent with the Birdeye MCP Server*).

**SolScope MCP** bridges the official **Birdeye MCP Server (`https://mcp.birdeye.so/mcp`)** with a **zero-key Solana Mainnet RPC + DexScreener hybrid fallback** and a **deterministic 0–100 SPL contract safety scorer**, preventing LLM decimal hallucinations and catching active Mint/Freeze authorities before an AI agent or trader touches a token.

---

## Architecture & Data Flow

```mermaid
flowchart LR
    UI["SolScope Web Terminal / Claude / Cursor"] --> MCP["SolScope MCP Server (@modelcontextprotocol/sdk)"]
    MCP --> CACHE["60s LRU Burst Cache"]
    CACHE -->|Primary: X-API-KEY| BDS["Birdeye MCP & BDS API (mcp.birdeye.so/mcp)"]
    CACHE -->|Zero-Key Fallback| RPC["Solana Mainnet RPC (getAccountInfo + getTokenLargestAccounts)"]
    CACHE -->|Zero-Key Fallback| DEX["DexScreener Solana Multi-Pool Aggregator"]
    BDS --> RUBRIC["Deterministic 4-Pillar Safety Scorer (0-100)"]
    RPC --> RUBRIC
    DEX --> RUBRIC
    RUBRIC --> MEMO["AI Research Memo & Interactive Copilot"]
```

---

## Core Features

1. **Official Birdeye MCP Tool Alignment + Zero-Key Resilience**
   - Exposes `birdeye_token_overview`, `birdeye_token_security`, `solscope_full_research_report`, and `solscope_list_watchlist` over standard Model Context Protocol (`stdio`) and local REST (`/api/*`).
   - Works **out-of-the-box with `$0` cost and zero API keys** via live Solana Mainnet RPC + DexScreener multi-pool aggregation, and automatically upgrades to Birdeye BDS when `BIRDEYE_API_KEY` is set.
2. **Deterministic 4-Pillar On-Chain Risk Rubric (`0–100`)**
   - **Authority & Contract Safety (`30 pts`)**: Verifies SPL Token & Token-2022 `mintAuthority` and `freezeAuthority` revocation directly on-chain; hard-caps safety scores when active freeze/mint keys exist.
   - **Whale & Supply Distribution (`25 pts`)**: Computes Top-10 non-vault holder concentration while separating DEX LP vaults.
   - **DEX Liquidity & Turnover (`25 pts`)**: Aggregates Solana DEX pool depth and flags abnormal wash-volume (`Vol/Liquidity > 35x`).
   - **Orderflow & Pair Maturity (`20 pts`)**: Detects extreme buy/sell execution asymmetry (`>93% buys` honeypot signature).
3. **Adversarial Stress-Test Sandbox (`RUGSIM`)**
   - One-click comparison between live Solana tokens (`JUP`, `BONK`, `RAY`, `JTO`) and an adversarial active-Freeze honeypot fixture (`11/100 HIGH RUG DANGER`).
4. **Live MCP JSON-RPC Trace Inspector**
   - Inspect every MCP tool call's arguments, upstream Birdeye endpoint mapping, cache status, and latency in milliseconds.

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Verify live Solana Mainnet + MCP research pipeline
npm run test:engine

# 3. Build frontend & start the unified SolScope MCP server (http://127.0.0.1:4174)
npm run build
npm run dev:api
```

For hot-reload frontend development:

```bash
# Terminal 1: API & MCP Bridge (port 4174)
npm run dev:api

# Terminal 2: Vite React UI (http://localhost:4173)
npm run dev:web
```

---

## Connect to Claude Code / Claude Desktop / Cursor (`.mcp.json`)

```json
{
  "mcpServers": {
    "birdeye-remote-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote@0.1.38",
        "https://mcp.birdeye.so/mcp"
      ],
      "env": {
        "x-api-key": "<YOUR_BIRDEYE_API_KEY>"
      }
    },
    "solscope-risk-mcp": {
      "command": "npx",
      "args": ["tsx", "src/mcp/server.ts"]
    }
  }
}
```

---

## Winter Challenge Race Update — Builder Reflections & Takeaways

- **What Inspired This Build**: Superteam Vietnam's *Build an AI-Powered Token Research Agent with the Birdeye MCP Server* Liveshop showed how quickly AI agents can query Solana DEX data via MCP — inspiring a visual, deterministic safety layer before execution.
- **Where I Got Stuck**:
  1. Passing raw MCP JSON (raw token decimals, nullable authority strings, and mixed LP vault accounts) straight into an LLM led to decimal errors and overlooked active Freeze Authorities.
  2. Parallel MCP tool bursts (`token_overview` + `token_security` + `ohlcv` + `holder_distribution`) easily hit free-tier CU/RPS limits, and public Solana RPCs throttle `getTokenLargestAccounts` on high-holder mints.
  3. On Windows behind a local proxy, Node.js `v22.16` built-in `fetch` ignores system proxy settings by default, timing out on external RPC/API calls.
- **How I Solved It**:
  1. Engineered a **Dual-Engine MCP Adapter** with a 60-second LRU cache that seamlessly fails over between Birdeye BDS/MCP and live Solana Mainnet RPC + DexScreener.
  2. Added deterministic **4-Pillar Risk Pre-Scoring** (with hard caps on active Mint/Freeze authorities) *before* AI synthesis.
  3. Built automatic proxy detection with `undici.ProxyAgent` so local agent servers connect reliably across any developer network environment.

---

## License

MIT
