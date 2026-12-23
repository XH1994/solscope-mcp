import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listTrendingPresets } from '../engine/birdeyeAdapter.ts';
import { isValidSolanaMintOrFixture } from '../engine/presets.ts';
import {
  answerCopilotQuestion,
  runTokenResearchAgent,
} from '../engine/researchAgent.ts';
import { getActiveProxyStatus } from '../engine/httpClient.ts';
import { MCP_TOOL_CATALOG, runMcpProtocolSelfTest } from '../mcp/server.ts';
import type {
  McpSelfTestResult,
  WorkshopTakeawaysConfig,
} from '../types/research.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const app = express();
app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ) {
        callback(null, true);
      } else {
        callback(new Error('CORS restricted to localhost'));
      }
    },
  })
);
app.use(express.json());

function readWorkshopConfig(): WorkshopTakeawaysConfig {
  const cfgPath = path.join(ROOT_DIR, 'config', 'workshop-takeaways.json');
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as WorkshopTakeawaysConfig;
}

function readMcpJsonConfig(): string {
  const mcpPath = path.join(ROOT_DIR, '.mcp.json');
  return fs.readFileSync(mcpPath, 'utf8');
}

function readLiveAuditSnippet(): string {
  const adapterSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'engine', 'birdeyeAdapter.ts'),
    'utf8'
  );
  const scorerSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'engine', 'riskScorer.ts'),
    'utf8'
  );

  const aStart = adapterSrc.indexOf('export function bigIntSupplyToUi');
  const aEnd = adapterSrc.indexOf('interface DexScreenerPair');
  const bigIntBlock =
    aStart !== -1 && aEnd !== -1
      ? adapterSrc.slice(aStart, aEnd).trim()
      : adapterSrc.split(/\r?\n/).slice(57, 128).join('\n');

  const sStart = scorerSrc.indexOf('// Deterministic Fail-Closed Hard Caps');
  const sEnd = scorerSrc.indexOf("let riskLevel: RiskBreakdown['riskLevel']");
  const capBlock =
    sStart !== -1 && sEnd !== -1
      ? scorerSrc.slice(sStart, sEnd).trim()
      : scorerSrc.split(/\r?\n/).slice(130, 155).join('\n');

  return `// Live Source: src/engine/birdeyeAdapter.ts (BigInt + Token-2022 Extensions)\n${bigIntBlock}\n\n// Live Source: src/engine/riskScorer.ts (Fail-Closed Hard Caps)\n${capBlock}`;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'SolScope MCP Research Engine v1.1',
    networkMode: getActiveProxyStatus(),
    birdeyeKeyConfigured: Boolean(process.env.BIRDEYE_API_KEY),
    birdeyeRemoteMcp: 'https://mcp.birdeye.so/mcp',
    toolsCount: MCP_TOOL_CATALOG.length,
  });
});

app.get('/api/presets', (_req, res) => {
  res.json({
    presets: listTrendingPresets(),
    mcpTools: MCP_TOOL_CATALOG,
    workshop: readWorkshopConfig(),
    mcpJsonText: readMcpJsonConfig(),
  });
});

app.get('/api/mcp/selftest', async (_req, res) => {
  try {
    const protocolTest = await runMcpProtocolSelfTest();
    const payload: McpSelfTestResult = {
      ...protocolTest,
      coreAuditCodeSnippet: readLiveAuditSnippet(),
    };
    res.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

app.get('/api/research/:mint', async (req, res) => {
  try {
    const queryOrMint = req.params.mint.trim();
    if (!queryOrMint || queryOrMint.length > 64) {
      res.status(400).json({
        error: 'Provide a valid Solana Base58 mint address or token symbol.',
      });
      return;
    }
    const headerKey = req.header('x-birdeye-key') || undefined;
    const report = await runTokenResearchAgent(queryOrMint, headerKey);
    res.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

app.post('/api/copilot', async (req, res) => {
  try {
    const { mint, question } = req.body as { mint?: string; question?: string };
    if (!mint || !question) {
      res.status(400).json({ error: 'Both mint and question are required.' });
      return;
    }
    if (!isValidSolanaMintOrFixture(mint)) {
      res.status(400).json({ error: 'Invalid Base58 Solana mint address.' });
      return;
    }
    const report = await runTokenResearchAgent(mint);
    const answer = answerCopilotQuestion(report, question);
    res.json({
      answer,
      score: report.risk.overallScore,
      symbol: report.overview.symbol,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

const distDir = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
}

const PORT = Number(process.env.PORT || 4174);
app.listen(PORT, '127.0.0.1', () => {
  console.log(
    `[SolScope MCP] API & Research Engine listening on http://127.0.0.1:${PORT} (${getActiveProxyStatus()})`
  );
});
