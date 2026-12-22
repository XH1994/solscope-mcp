import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import {
  fetchTokenResearchBundle,
  listTrendingPresets,
} from '../engine/birdeyeAdapter.ts';
import {
  ADVERSARIAL_MINT,
  isValidSolanaMintOrFixture,
} from '../engine/presets.ts';
import { runTokenResearchAgent } from '../engine/researchAgent.ts';

export const MCP_TOOL_CATALOG = [
  {
    name: 'birdeye_token_overview',
    upstream: 'https://mcp.birdeye.so/mcp -> /defi/token_overview',
    description:
      'Fetch Solana token price, 24h volume, base-pair DEX liquidity, FDV, and buy/sell orderflow.',
  },
  {
    name: 'birdeye_token_security',
    upstream: 'https://mcp.birdeye.so/mcp -> /defi/token_security',
    description:
      'Fail-closed audit of SPL / Token-2022 Mint & Freeze authorities, permanentDelegate/transferFee extensions, and 2-hop PDA holder distribution.',
  },
  {
    name: 'solscope_full_research_report',
    upstream: 'Chained Birdeye MCP + Deterministic 4-Pillar Safety Scorer',
    description:
      'Run the full SolScope research pipeline returning deterministic 0-100 safety score, risk flags, OHLCV, and execution playbook.',
  },
  {
    name: 'solscope_list_watchlist',
    upstream: 'Curated Solana Presets + Adversarial Token-2022 Fixture',
    description:
      'List curated Solana tokens (JUP, ORCA, BONK, RAY) and the Token-2022 adversarial honeypot fixture.',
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
    version: '1.1.0',
  });

  server.tool(
    'birdeye_token_overview',
    'Fetch Solana token market overview (price, base-matched DEX liquidity, 24h volume, buy/sell counts) via Birdeye MCP + DexScreener fallback.',
    {
      address: solanaMintSchema.describe('Solana SPL / Token-2022 mint address'),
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
    'Fail-closed audit of Solana SPL Mint/Freeze authorities, Token-2022 permanentDelegate & transferFeeConfig extensions, and BigInt supply.',
    {
      address: solanaMintSchema.describe('Solana SPL / Token-2022 mint address'),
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
      address: solanaMintSchema.describe('Solana SPL / Token-2022 mint address'),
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
    'Return preset Solana tokens and adversarial Token-2022 security test cases.',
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

export async function runMcpProtocolSelfTest(liveMint = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN') {
  const t0 = Date.now();
  const server = createSolScopeMcpServer();
  const client = new Client(
    { name: 'solscope-selftest-client', version: '1.1.0' },
    { capabilities: {} }
  );

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  try {
    const toolsList = await client.listTools();
    const registeredTools = toolsList.tools.map((t) => t.name);

    const liveRes = await client.callTool({
      name: 'solscope_full_research_report',
      arguments: { address: liveMint },
    });
    const liveContent = (liveRes.content as { type: string; text: string }[])[0];
    const liveParsed = JSON.parse(liveContent.text);

    const rugRes = await client.callTool({
      name: 'solscope_full_research_report',
      arguments: { address: ADVERSARIAL_MINT },
    });
    const rugContent = (rugRes.content as { type: string; text: string }[])[0];
    const rugParsed = JSON.parse(rugContent.text);

    return {
      ok: true,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - t0,
      serverName: 'solscope-birdeye-mcp v1.1.0 (InMemoryTransport JSON-RPC)',
      registeredTools,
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
        criticalFlags: (rugParsed.security.securityFlags as { severity: string; code: string }[])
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
