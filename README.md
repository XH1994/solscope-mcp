# SolScope MCP — Fail-Closed 6-Tool Solana Token Research & Token-2022 Risk Radar

> Built by **Hugo Xie ([@XH1994_sol](https://x.com/XH1994_sol) · `github.com/xh1994`)** during **Superteam Vietnam — Build Station: Winter Challenge** (*Liveshop: Build an AI-Powered Token Research Agent with the Birdeye MCP Server* by **Tran Ba Dat**, Senior Backend Developer at Birdeye Data).
>
> **Live Interactive Demo:** https://xh1994.github.io/solscope-mcp/

**SolScope MCP** implements **Tran Ba Dat's Slide 11 Token Research Playbook (*"Six tools: one finds the token, five answer"*)** while solving the #1 barrier for free-tier Solana builders: on Birdeye's free plan, **`get-defi-token_security`** and **`get-holder-v1-distribution`** are gated behind the paid **`Lite+`** tier. SolScope pairs Birdeye's Remote MCP Server (`https://mcp.birdeye.so/mcp`) with a **Fail-Closed Solana Mainnet RPC + DexScreener Dual-Engine Fallback**, unlocking SPL & Token-2022 contract security, exact `BigInt` supply math, and 2-hop PDA holder auditing at **`$0` cost** (and seamlessly upgrading when a Birdeye `Lite+` key is provided).

---

## Tran Ba Dat's Slide 11 Playbook Implemented (`1 Finds + 5 Answer`)

| Slide 11 Question | Official Birdeye MCP Tool | Birdeye Plan Tier | SolScope Dual-Engine Upgrade |
| :--- | :--- | :--- | :--- |
| **1. Which token?** | `get-defi-v3-search` | Free | Resolves token symbol/name (`JUP`, `BONK`, `WIF`) → verified Solana Base58 mint |
| **2. Is it alive?** | `get-defi-token_overview` | Free | Base-pair filtered price, market cap, multi-pool liquidity & 24h volume |
| **3. Is it safe?** | `get-defi-token_security` | **Lite+** *(Unlocked Free)* | Fail-closed SPL & Token-2022 Mint/Freeze, `permanentDelegate`, `transferFeeConfig` & `BigInt` supply via Solana RPC |
| **4. Who holds it?** | `get-holder-v1-distribution` | **Lite+** *(Unlocked Free)* | 2-hop `getMultipleAccounts` DEX/Program PDA vault vs EOA whale classifier |
| **5. Who is buying?** | `get-defi-v2-tokens-top_traders` | Free | 24h buy/sell execution split, `>93%` buy honeypot detector & Vol/Liq wash ratio |
| **6. How has price moved?** | `get-defi-v3-ohlcv` | Free | Birdeye 1H candles (with key) + transparent 24H anchor trajectory (zero-key) |

*(Plus `solscope_full_research_report` — scoping the AI agent strictly to these 6 tools with a 60s LRU burst cache so it never gets lost across ~100 MCP tools or burns runaway paid/x402 calls.)*

---

## Architecture & Fail-Closed Pipeline

```mermaid
flowchart LR
    CLIENT["SolScope Web Terminal / Claude Code / Cursor"] --> MCP["SolScope 6-Tool MCP Server (@modelcontextprotocol/sdk)"]
    MCP --> CACHE["60s LRU Burst Cache (Cost & Rate Guard)"]
    CACHE -->|Lite+ Key Configured| BDS["Birdeye MCP & BDS API (mcp.birdeye.so/mcp)"]
    CACHE -->|Zero-Key Lite+ Unlock| RPC["Solana Mainnet Multi-RPC (getAccountInfo + 2-Hop getMultipleAccounts)"]
    CACHE -->|Zero-Key Search & Flow| DEX["DexScreener Base-Matched Solana Pools"]
    BDS --> RUBRIC["Fail-Closed 4-Pillar Safety Scorer (0-100)"]
    RPC --> RUBRIC
    DEX --> RUBRIC
    RUBRIC --> MEMO["Deterministic Synthesis & Local MCP Copilot"]
```

---

## Quick Start (`$0` Zero-Key Mode Ready Out of the Box)

```bash
# 1. Install dependencies
npm install

# 2. Run unit, BigInt, Fail-Closed, Live Mainnet & 7-Tool MCP JSON-RPC protocol tests
npm run test:engine

# 3. Build frontend & start the unified SolScope MCP server (http://127.0.0.1:4174)
npm run build
npm run dev:api
```

---

## Drop-In `.mcp.json` (Claude Code / Claude Desktop / Cursor)

Included directly at [`.mcp.json`](./.mcp.json) in the repository root using official `mcp-remote` `--header` authentication:

```json
{
  "mcpServers": {
    "birdeye-remote-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote@0.1.38",
        "https://mcp.birdeye.so/mcp",
        "--header",
        "x-api-key:${BIRDEYE_API_KEY}"
      ],
      "env": {
        "BIRDEYE_API_KEY": "<YOUR_BIRDEYE_API_KEY>"
      }
    },
    "solscope-risk-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "tsx",
        "./src/mcp/server.ts"
      ],
      "env": {
        "BIRDEYE_API_KEY": ""
      }
    }
  }
}
```

---

## License

MIT
