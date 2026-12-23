import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import {
  fetchTokenResearchBundle,
  resolveSolanaTokenSearch,
} from '../engine/birdeyeAdapter.ts';
import {
  ADVERSARIAL_MINT,
  isValidSolanaMintOrFixture,
} from '../engine/presets.ts';
import { runTokenResearchAgent } from '../engine/researchAgent.ts';

/**
 * Directly aligned with Tran Ba Dat's Winter Challenge Liveshop Slide 11 Playbook:
 * "THE PLAYBOOK — Six tools: one finds the token, five answer"
 * Plus SolScope's deterministic 0-100 orchestrator (`solscope_full_research_report`).
 */
export const MCP_TOOL_CATALOG = [
  {
    name: 'get-defi-v3-search',
    upstream: 'Q1: Which token? · /defi/v3/search',
    description:
      'Resolve a Solana token symbol or name (e.g. JUP, BONK, ORCA) to its verified Base58 mint address.',
  },
  {
    name: 'get-defi-token_overview',
    upstream: 'Q2: Is it alive? · /defi/token_overview',
    description:
      'Fetch live price, market cap, base-pair DEX liquidity, and 24h volume.',
  },
  {
    name: 'get-defi-token_security',
    upstream: 'Q3: Is it safe? · Lite+ Unlocked Free via Solana RPC',
    description:
      'Fail-closed SPL & Token-2022 Mint/Freeze authority, permanentDelegate, transferFeeConfig, and BigInt supply audit.',
  },
  {
    name: 'get-holder-v1-distribution',
    upstream: 'Q4: Who holds it? · Lite+ Unlocked Free via 2-Hop RPC',
    description:
      '2-hop getMultipleAccounts DEX/Program PDA vault vs EOA whale supply distribution.',
  },
  {
    name: 'get-defi-v2-tokens-top_traders',
    upstream: 'Q5: Who is buying? · /defi/v2/tokens/top_traders',
    description:
      'Analyze 24h buys vs sells orderflow split, >93% buy honeypot asymmetry, and Vol/Liquidity turnover.',
  },
  {
    name: 'get-defi-v3-ohlcv',
    upstream: 'Q6: How has price moved? · /defi/v3/ohlcv',
    description:
      'Return 24h hourly price & volume trend candles (Birdeye 1H or transparent zero-key anchor curve).',
  },
  {
    name: 'solscope_full_research_report',
    upstream: 'Scoped 6-Tool Orchestrator + Deterministic 0-100 Rubric',
    description:
      'Chain all 6 Playbook tools with a 60s burst cache into a fail-closed 0-100 safety radar & execution memo.',
  },
];

const solanaMintSchema = z
  .string()
  .trim()
  .refine(
    isValidSolanaMintOrFixture,
    'Must be a valid Base58 Solana SPL mint address (32-44 chars)'
  );

export function createSolScopeMcpServer(): McpServer {
  const server = new McpServer({
    name: 'solscope-birdeye-mcp',
    version: '1.2.0',
  });

  // Tool 1: Which token?
  server.tool(
    'get-defi-v3-search',
    'Playbook Q1 (Which token?): Resolve token name or symbol to the verified Solana mint address.',
    {
      keyword: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .describe('Token symbol, name, or Solana mint address'),
    },
    async ({ keyword }) => {
      const res = await resolveSolanaTokenSearch(keyword);
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    }
  );

  // Tool 2: Is it alive?
  server.tool(
    'get-defi-token_overview',
    'Playbook Q2 (Is it alive?): Fetch Solana token price, market cap, base-pair liquidity, and 24h volume.',
    {
      address: solanaMintSchema.describe('Solana SPL / Token-2022 mint address'),
    },
    async ({ address }) => {
      const bundle = await fetchTokenResearchBundle(address);
      return {
        content: [
          { type: 'text', text: JSON.stringify(bundle.overview, null, 2) },
        ],
      };
    }
  );

  // Tool 3: Is it safe? (Lite+ unlocked free via Solana RPC)
  server.tool(
    'get-defi-token_security',
    'Playbook Q3 (Is it safe? · Lite+ Unlocked Free): Fail-closed audit of SPL & Token-2022 authorities, extensions, and BigInt supply.',
    {
      address: solanaMintSchema.describe('Solana SPL / Token-2022 mint address'),
    },
    async ({ address }) => {
      const bundle = await fetchTokenResearchBundle(address);
      return {
        content: [
          { type: 'text', text: JSON.stringify(bundle.security, null, 2) },
        ],
      };
    }
  );

  // Tool 4: Who holds it? (Lite+ unlocked free via 2-hop Solana RPC)
  server.tool(
    'get-holder-v1-distribution',
    'Playbook Q4 (Who holds it? · Lite+ Unlocked Free): Inspect holder concentration separating DEX/Program PDA vaults from EOA whales.',
    {
      address: solanaMintSchema.describe('Solana SPL / Token-2022 mint address'),
    },
    async ({ address }) => {
      const bundle = await fetchTokenResearchBundle(address);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                holderScanStatus: bundle.security.holderScanStatus,
                top10HolderPct: bundle.security.top10HolderPct,
                top10NonVaultPct: bundle.security.top10NonVaultPct,
                topHolders: bundle.security.topHolders,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // Tool 5: Who is buying?
  server.tool(
    'get-defi-v2-tokens-top_traders',
    'Playbook Q5 (Who is buying?): Inspect 24h buys vs sells execution balance and Vol/Liquidity turnover.',
    {
      address: solanaMintSchema.describe('Solana SPL / Token-2022 mint address'),
    },
    async ({ address }) => {
      const bundle = await fetchTokenResearchBundle(address);
      const total =
        bundle.overview.txns24hBuys + bundle.overview.txns24hSells;
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                symbol: bundle.overview.symbol,
                primaryDex: bundle.overview.primaryDex,
                buys24h: bundle.overview.txns24hBuys,
                sells24h: bundle.overview.txns24hSells,
                buySharePct:
                  total > 0
                    ? Number(
                        ((bundle.overview.txns24hBuys / total) * 100).toFixed(1)
                      )
                    : 50,
                volume24hUsd: bundle.overview.volume24hUsd,
                liquidityUsd: bundle.overview.liquidityUsd,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // Tool 6: How has price moved?
  server.tool(
    'get-defi-v3-ohlcv',
    'Playbook Q6 (How has price moved?): Return 24h 1H price & volume candles.',
    {
      address: solanaMintSchema.describe('Solana SPL / Token-2022 mint address'),
    },
    async ({ address }) => {
      const bundle = await fetchTokenResearchBundle(address);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { mode: bundle.ohlcvMode, bars: bundle.ohlcv },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // Scoped 6-tool orchestrator
  server.tool(
    'solscope_full_research_report',
    'Run Tran Ba Dat’s complete 6-tool Token Research Playbook with deterministic 0-100 fail-closed risk scoring.',
    {
      query: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .describe('Solana Base58 mint address OR token symbol/name'),
    },
    async ({ query }) => {
      const report = await runTokenResearchAgent(query);
      return {
        content: [
          { type: 'text', text: JSON.stringify(report, null, 2) },
        ],
      };
    }
  );

  return server;
}

export async function runMcpProtocolSelfTest(
  liveMint = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
) {
  const t0 = Date.now();
  const server = createSolScopeMcpServer();
  const client = new Client(
    { name: 'solscope-selftest-client', version: '1.2.0' },
    { capabilities: {} }
  );

  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  try {
    const toolsList = await client.listTools();
    const registeredTools = toolsList.tools.map((t) => t.name);

    // Test Tool #1 (`get-defi-v3-search` — "Which token?")
    const searchRes = await client.callTool({
      name: 'get-defi-v3-search',
      arguments: { keyword: 'JUP' },
    });
    const searchParsed = JSON.parse(
      (searchRes.content as { type: string; text: string }[])[0].text
    );

    const liveRes = await client.callTool({
      name: 'solscope_full_research_report',
      arguments: { query: liveMint },
    });
    const liveParsed = JSON.parse(
      (liveRes.content as { type: string; text: string }[])[0].text
    );

    const rugRes = await client.callTool({
      name: 'solscope_full_research_report',
      arguments: { query: ADVERSARIAL_MINT },
    });
    const rugParsed = JSON.parse(
      (rugRes.content as { type: string; text: string }[])[0].text
    );

    return {
      ok: true,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - t0,
      serverName: 'solscope-birdeye-mcp v1.2.0 (6-Tool Playbook · InMemoryTransport)',
      registeredTools,
      searchCheck: {
        query: 'JUP',
        resolvedMint: String(searchParsed.address),
        resolvedSymbol: String(searchParsed.symbol),
      },
      liveCheck: {
        mint: liveMint,
        symbol: String(liveParsed.overview.symbol),
        authoritiesVerified: Boolean(liveParsed.security.authoritiesVerified),
        mintAuthority: liveParsed.security.mintAuthority,
        freezeAuthority: liveParsed.security.freezeAuthority,
        overallScore: Number(liveParsed.risk.overallScore),
      },
      adversarialCheck: {
        symbol: String(rugParsed.overview.symbol),
        overallScore: Number(rugParsed.risk.overallScore),
        verdict: String(rugParsed.risk.verdict),
        criticalFlags: (
          rugParsed.security.securityFlags as {
            severity: string;
            code: string;
          }[]
        )
          .filter((f) => f.severity === 'critical')
          .map((f) => f.code),
      },
    };
  } finally {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

const isDirectExecution =
  process.argv[1] &&
  (process.argv[1].endsWith('mcp/server.ts') ||
    process.argv[1].endsWith('mcp\\server.ts'));

if (isDirectExecution) {
  const server = createSolScopeMcpServer();
  const transport = new StdioServerTransport();
  server.connect(transport).catch((err) => {
    console.error('SolScope MCP stdio error:', err);
    process.exit(1);
  });
}
