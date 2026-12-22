# SolScope MCP — Fail-Closed Solana AI Token Research & Token-2022 Risk Radar

> Built by **Hugo Xie ([@XH1994_sol](https://x.com/XH1994_sol) · `github.com/xh1994`)** for **Superteam Vietnam — Build Station: Winter Challenge** (*Liveshop: Build an AI-Powered Token Research Agent with the Birdeye MCP Server*).

**SolScope MCP** pairs the official **Birdeye Remote MCP Server (`https://mcp.birdeye.so/mcp`)** with a **Fail-Closed Solana Mainnet RPC + DexScreener Dual-Engine Adapter** and a **Deterministic 4-Pillar Safety Rubric (`0–100`)**. It eliminates `BigInt` decimal overflow hallucinations, audits dangerous **SPL Token-2022 extensions** (`permanentDelegate`, `transferFeeConfig`, `defaultAccountState`), and separates DEX/Program PDA vaults from EOA whale wallets before LLM synthesis.

---

## Architecture & Fail-Closed Pipeline

```mermaid
flowchart LR
    CLIENT["SolScope Web Terminal / Claude Code / Cursor"] --> MCP["SolScope MCP Server (@modelcontextprotocol/sdk)"]
    MCP --> CACHE["60s LRU Burst Cache"]
    CACHE -->|Primary: X-API-KEY| BDS["Birdeye MCP & BDS API (mcp.birdeye.so/mcp)"]
    CACHE -->|Zero-Key On-Chain Audit| RPC["Solana Mainnet Multi-RPC (getAccountInfo + 2-Hop getMultipleAccounts)"]
    CACHE -->|Zero-Key Market Flow| DEX["DexScreener Base-Matched Solana Pools"]
    BDS --> RUBRIC["Fail-Closed 4-Pillar Safety Scorer (0-100)"]
    RPC --> RUBRIC
    DEX --> RUBRIC
    RUBRIC --> MEMO["Deterministic Synthesis & Local MCP Copilot"]
```

---

## Key Engineering Highlights

1. **Fail-Closed SPL & Token-2022 Extension Security Audit**
   - Unlike naive wrappers that default missing RPC responses to `mintAuthority: null` (*Revoked / Safe*), SolScope tracks `authoritiesVerified` and **fails closed** (capping unverified tokens at `<= 55/100`).
   - Parses `getAccountInfo(jsonParsed)` **Token-2022 extensions** directly on-chain to catch active **`permanentDelegate`** seizure hooks, confiscatory **`transferFeeConfig`** taxes (e.g., `2500 bps / 25%`), and **`defaultAccountState: frozen`** traps.
2. **Exact `BigInt` Supply Math (Zero `MAX_SAFE_INTEGER` Overflow)**
   - Meme coins like `BONK` have raw u64 supplies (`~8.88 × 10^18`) exceeding JavaScript's `Number.MAX_SAFE_INTEGER` (`9.007 × 10^15`) by **1,000x**. `bigIntSupplyToUi()` performs exact `BigInt` quotient/remainder scaling before floating conversion.
3. **2-Hop `getMultipleAccounts` PDA Vault vs EOA Whale Classifier**
   - Because `getTokenLargestAccounts` returns SPL Token Accounts (not AMM pool PDAs), SolScope inspects each token account's `.owner` authority and checks both known DEX authorities (Raydium V4/CPMM, Orca, Meteora) and non-System-Program PDAs to distinguish protocol vaults from insider EOA wallets.
4. **Verified In-Memory MCP JSON-RPC Protocol Self-Test**
   - Ships with an automated `@modelcontextprotocol/sdk` `Client ↔ McpServer` `InMemoryTransport` handshake test (`npm run test:engine` and `/api/mcp/selftest` in the live UI).

---

## Quick Start (`$0` Zero-Key Mode Ready Out of the Box)

```bash
# 1. Install dependencies
npm install

# 2. Run unit, BigInt, Fail-Closed, Live Mainnet & MCP JSON-RPC protocol tests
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

> **Note for Claude Desktop**: If launching from a global config file outside this directory, set `"cwd"` to your local `solscope-mcp` absolute path or pass the absolute path to `src/mcp/server.ts`.

---

## Winter Challenge Race Update — Real Blockers & Reusable Takeaways

- **What Inspired This Build**: Superteam Vietnam's *Build an AI-Powered Token Research Agent with the Birdeye MCP Server* workshop demonstrated how cleanly MCP bridges live Solana data into AI workflows — inspiring a deterministic contract safety layer in front of LLM synthesis.
- **Where I Got Stuck**:
  1. `BONK`'s raw supply (`8.88e18`) overflowed `Number.MAX_SAFE_INTEGER`, and naive SPL checks missed Token-2022 `permanentDelegate` and `transferFeeConfig` traps.
  2. Free public Solana RPCs block unindexed `getTokenLargestAccounts` (`HTTP 403 / 429`), and naive `null` defaults fail open when RPCs time out.
  3. DexScreener token lookups return pairs where major tokens (`JUP`, `SOL`, `USDC`) are the *quote* token, corrupting symbol/price unless filtered strictly by `baseToken.address === mint`.
- **How I Solved It**:
  - Built a **Fail-Closed Dual-Engine MCP Adapter** combining Birdeye MCP (`mcp.birdeye.so/mcp`) with multi-RPC failover, `BigInt` supply scaling, Token-2022 extension parsing, 2-hop PDA owner classification, and a 60s LRU burst cache.

---

## License

MIT
