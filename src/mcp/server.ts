import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { fetchTokenResearchBundle, listTrendingPresets } from '../engine/birdeyeAdapter.ts';
import { runTokenResearchAgent } from '../engine/researchAgent.ts';

export const MCP_TOOL_CATALOG = [
  {
    name: 'birdeye_token_overview',
    upstream: 'https://mcp.birdeye.so/mcp -> /defi/token_overview',
    description:
      'Fetch live Solana token price, 24h volume, aggregated DEX liquidity, FDV, and buy/sell orderflow.',
  },
  {
    name: 'birdeye_token_security',
    upstream: 'https://mcp.birdeye.so/mcp -> /defi/token_security',
    description:
      'Audit SPL / Token-2022 Mint & Freeze authorities and Top-10 non-vault holder concentration on Solana.',
  },
  {
    name: 'solscope_full_research_report',
    upstream: 'Chained Birdeye MCP + Deterministic 0-100 Safety Scorer',
    description:
      'Run the full SolScope AI research pipeline returning deterministic 0-100 safety score, risk flags, OHLCV, and actionable memo.',
  },
  {
    name: 'solscope_list_watchlist',
    upstream: 'Curated Solana Presets + Adversarial Rug Fixture',
    description:
      'List curated Solana tokens (JUP, BONK, RAY, JTO) and the adversarial honeypot test fixture.',
  },
];

export function createSolScopeMcpServer(): McpServer {
  const server = new McpServer({
    name: 'solscope-birdeye-mcp',
    version: '1.0.0',
  });

  server.tool(
    'birdeye_token_overview',
    'Fetch live Solana token market overview (price, liquidity, 24h volume, buy/sell counts) via Birdeye MCP + DexScreener fallback.',
    {
      address: z.string().min(32).describe('Solana SPL token mint address'),
    },
    async ({ address }) => {
      const bundle = await fetchTokenResearchBundle(address);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(bundle.overview, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    'birdeye_token_security',
    'Audit Solana SPL Mint/Freeze authority status, Token-2022 flag, and Top-10 holder concentration.',
    {
      address: z.string().min(32).describe('Solana SPL token mint address'),
    },
    async ({ address }) => {
      const bundle = await fetchTokenResearchBundle(address);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(bundle.security, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    'solscope_full_research_report',
    'Generate a deterministic 0-100 Solana token safety & investment research report chaining Birdeye MCP tools.',
    {
      address: z.string().min(32).describe('Solana SPL token mint address'),
    },
    async ({ address }) => {
      const report = await runTokenResearchAgent(address);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(report, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    'solscope_list_watchlist',
    'Return preset Solana tokens and adversarial security test cases.',
    {},
    async () => {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(listTrendingPresets(), null, 2),
          },
        ],
      };
    }
  );

  return server;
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
