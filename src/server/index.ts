import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listTrendingPresets } from '../engine/birdeyeAdapter.ts';
import {
  answerCopilotQuestion,
  runTokenResearchAgent,
} from '../engine/researchAgent.ts';
import { getActiveProxyStatus } from '../engine/httpClient.ts';
import { MCP_TOOL_CATALOG } from '../mcp/server.ts';
import type { WorkshopTakeawaysConfig } from '../types/research.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const app = express();
app.use(cors());
app.use(express.json());

function readWorkshopConfig(): WorkshopTakeawaysConfig {
  const cfgPath = path.join(ROOT_DIR, 'config', 'workshop-takeaways.json');
  const raw = fs.readFileSync(cfgPath, 'utf8');
  return JSON.parse(raw) as WorkshopTakeawaysConfig;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'SolScope MCP Research Engine',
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
  });
});

app.get('/api/research/:mint', async (req, res) => {
  try {
    const mint = req.params.mint;
    const headerKey = req.header('x-birdeye-key') || undefined;
    const report = await runTokenResearchAgent(mint, headerKey);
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
    const report = await runTokenResearchAgent(mint);
    const answer = answerCopilotQuestion(report, question);
    res.json({ answer, score: report.risk.overallScore, symbol: report.overview.symbol });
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
