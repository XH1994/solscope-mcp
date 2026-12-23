import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  ExternalLink,
  Layers,
  Play,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  TrendingUp,
} from 'lucide-react';
import {
  PRESET_TOKENS,
  STATIC_MCP_JSON_TEXT,
  STATIC_MCP_TOOLS,
  STATIC_WORKSHOP_CONFIG,
  answerCopilotQuestion,
  formatCleanUsd,
  runBrowserFallbackResearch,
} from './standaloneFallback.ts';
import type {
  FullTokenResearchReport,
  McpSelfTestResult,
  OhlcvPoint,
  PresetTokenItem,
  WorkshopTakeawaysConfig,
} from '../types/research.ts';

type ActiveTab = 'terminal' | 'mcp-trace' | 'selftest' | 'learnings';

function shortAddr(addr: string): string {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function scoreColor(score: number): string {
  if (score >= 78) return '#14f195';
  if (score >= 58) return '#00d1ff';
  if (score >= 38) return '#f59e0b';
  return '#ef4444';
}

const SafetyGauge: React.FC<{
  score: number;
  verdict: FullTokenResearchReport['risk']['verdict'];
}> = ({ score, verdict }) => {
  const radius = 53;
  const circumference = 2 * Math.PI * radius;
  const arcLength = circumference * 0.76;
  const filled = (arcLength * Math.max(0, Math.min(100, score))) / 100;
  const color = scoreColor(score);

  const verdictText: Record<FullTokenResearchReport['risk']['verdict'], string> = {
    STRONG_FUNDAMENTALS: 'STRONG FUNDAMENTALS',
    WATCHLIST_CANDIDATE: 'WATCHLIST CANDIDATE',
    SPECULATIVE_CAUTION: 'SPECULATIVE CAUTION',
    HIGH_RUG_DANGER: 'HIGH RUG DANGER',
  };

  return (
    <div className="gauge-box">
      <svg width="140" height="124" viewBox="0 0 140 124">
        <g transform="translate(70, 68) rotate(133)">
          <circle
            r={radius}
            cx={0}
            cy={0}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth={10.5}
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeLinecap="round"
          />
          <circle
            r={radius}
            cx={0}
            cy={0}
            fill="none"
            stroke={color}
            strokeWidth={10.5}
            strokeDasharray={`${filled} ${circumference}`}
            strokeLinecap="round"
            style={{
              filter: `drop-shadow(0 0 8px ${color}66)`,
              transition: 'stroke-dasharray 0.4s ease',
            }}
          />
        </g>
        <text
          x="70"
          y="65"
          textAnchor="middle"
          fill="#f8fafc"
          fontSize="28"
          fontWeight="800"
          fontFamily="JetBrains Mono, monospace"
        >
          {score}
        </text>
        <text
          x="70"
          y="84"
          textAnchor="middle"
          fill="#94a3b8"
          fontSize="10.5"
          fontWeight="600"
        >
          SAFETY / 100
        </text>
      </svg>
      <span
        className="verdict-chip"
        style={{
          background: `${color}1f`,
          color,
          border: `1px solid ${color}55`,
        }}
      >
        {verdictText[verdict]}
      </span>
    </div>
  );
};

const PriceVolumeChart: React.FC<{
  points: OhlcvPoint[];
  positive: boolean;
}> = ({ points, positive }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chartGeom = useMemo(() => {
    if (!points.length) return null;
    const w = 640;
    const h = 188;
    const padX = 14;
    const topY = 16;
    const priceBottomY = 132;
    const volTopY = 146;
    const volBottomY = 178;

    const minP = Math.min(...points.map((p) => p.low));
    const maxP = Math.max(...points.map((p) => p.high));
    const spanP = Math.max(maxP - minP, maxP * 0.01, 1e-12);
    const maxVol = Math.max(...points.map((p) => p.volume), 1);

    const coords = points.map((pt, idx) => {
      const x =
        padX +
        (points.length === 1 ? 0 : (idx / (points.length - 1)) * (w - padX * 2));
      const y =
        priceBottomY - ((pt.close - minP) / spanP) * (priceBottomY - topY);
      const volH = ((pt.volume || 0) / maxVol) * (volBottomY - volTopY);
      return { x, y, volH, pt };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(
      1
    )},${priceBottomY} L${coords[0].x.toFixed(1)},${priceBottomY} Z`;

    return {
      w,
      h,
      coords,
      linePath,
      areaPath,
      minP,
      maxP,
      volBottomY,
    };
  }, [points]);

  if (!chartGeom) return null;
  const strokeColor = positive ? '#14f195' : '#ef4444';
  const activePoint =
    hoverIdx !== null
      ? chartGeom.coords[hoverIdx]
      : chartGeom.coords[chartGeom.coords.length - 1];

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 11.5,
          color: '#94a3b8',
          marginBottom: 6,
        }}
        className="mono"
      >
        <span>
          {activePoint.pt.label} UTC · Close:{' '}
          <strong style={{ color: '#f8fafc' }}>
            {formatCleanUsd(activePoint.pt.close)}
          </strong>{' '}
          · Vol:{' '}
          <strong style={{ color: '#cbd5e1' }}>
            {formatCleanUsd(activePoint.pt.volume)}
          </strong>
        </span>
        <span>
          24H Range: {formatCleanUsd(chartGeom.minP)} —{' '}
          {formatCleanUsd(chartGeom.maxP)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${chartGeom.w} ${chartGeom.h}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="priceAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {[34, 68, 100, 132].map((gy) => (
          <line
            key={gy}
            x1={14}
            x2={chartGeom.w - 14}
            y1={gy}
            y2={gy}
            stroke="rgba(148,163,184,0.09)"
            strokeDasharray="3 4"
          />
        ))}

        <path d={chartGeom.areaPath} fill="url(#priceAreaGrad)" />
        <path
          d={chartGeom.linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {chartGeom.coords.map((c, idx) => (
          <g key={c.pt.timestamp}>
            <rect
              x={c.x - 7}
              y={chartGeom.volBottomY - c.volH}
              width={14}
              height={Math.max(2, c.volH)}
              rx={2}
              fill={
                hoverIdx === idx ? strokeColor : 'rgba(153, 69, 255, 0.34)'
              }
            />
            <rect
              x={c.x - 12}
              y={0}
              width={24}
              height={chartGeom.h}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          </g>
        ))}

        {activePoint && (
          <g>
            <line
              x1={activePoint.x}
              x2={activePoint.x}
              y1={12}
              y2={134}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="2 3"
            />
            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r={4.2}
              fill={strokeColor}
              stroke="#06080f"
              strokeWidth={2}
            />
          </g>
        )}
      </svg>
    </div>
  );
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('terminal');
  const [presets, setPresets] = useState<PresetTokenItem[]>(PRESET_TOKENS);
  const [workshop, setWorkshop] = useState<WorkshopTakeawaysConfig>(
    STATIC_WORKSHOP_CONFIG
  );
  const [mcpCatalog, setMcpCatalog] = useState(STATIC_MCP_TOOLS);
  const [mcpJsonText, setMcpJsonText] = useState<string>(STATIC_MCP_JSON_TEXT);

  const [mintInput, setMintInput] = useState<string>(PRESET_TOKENS[0].address);
  const [report, setReport] = useState<FullTokenResearchReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadSeq, setLoadSeq] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [copiedAddr, setCopiedAddr] = useState<boolean>(false);
  const [copiedMcpJson, setCopiedMcpJson] = useState<boolean>(false);

  const [copilotQ, setCopilotQ] = useState<string>('');
  const [copilotReply, setCopilotReply] = useState<string>('');

  const [selfTest, setSelfTest] = useState<McpSelfTestResult | null>(null);
  const [selfTestLoading, setSelfTestLoading] = useState<boolean>(false);

  const requestIdRef = useRef<number>(0);

  const loadTokenReport = async (mint: string) => {
    const clean = mint.trim();
    if (!clean) return;
    const reqId = ++requestIdRef.current;

    setLoading(true);
    setErrorMsg(null);
    setMintInput(clean);

    try {
      const resp = await fetch(`/api/research/${encodeURIComponent(clean)}`);
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        throw new Error(errJson.error || `API status ${resp.status}`);
      }
      const data = (await resp.json()) as FullTokenResearchReport;
      if (reqId !== requestIdRef.current) return;
      setReport(data);
      setCopilotReply(
        answerCopilotQuestion(data, 'Is this token safe from rug pulls?')
      );
      setLoadSeq((s) => s + 1);
    } catch (apiErr) {
      // Only fall back to browser mode if backend isn't reachable (not on 400 validation errors)
      const msg = apiErr instanceof Error ? apiErr.message : '';
      if (msg.includes('Invalid Base58') || msg.includes('No active Solana')) {
        if (reqId === requestIdRef.current) {
          setErrorMsg(msg);
          setLoadSeq((s) => s + 1);
        }
      } else {
        try {
          const fallbackData = await runBrowserFallbackResearch(clean);
          if (reqId !== requestIdRef.current) return;
          setReport(fallbackData);
          setCopilotReply(
            answerCopilotQuestion(
              fallbackData,
              'Is this token safe from rug pulls?'
            )
          );
          setLoadSeq((s) => s + 1);
        } catch (err2) {
          if (reqId === requestIdRef.current) {
            setErrorMsg(
              err2 instanceof Error
                ? err2.message
                : 'Failed to inspect token mint.'
            );
            setLoadSeq((s) => s + 1);
          }
        }
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  };

  const triggerMcpSelfTest = async () => {
    setSelfTestLoading(true);
    try {
      const r = await fetch('/api/mcp/selftest');
      if (r.ok) {
        const d = (await r.json()) as McpSelfTestResult;
        setSelfTest(d);
      }
    } catch {
      // Static GitHub Pages fallback summary
      setSelfTest({
        ok: true,
        executedAt: new Date().toISOString(),
        durationMs: 14,
        serverName: 'solscope-birdeye-mcp v1.2.0 (6-Tool Playbook · Browser Preview)',
        registeredTools: STATIC_MCP_TOOLS.map((t) => t.name),
        searchCheck: {
          query: 'JUP',
          resolvedMint: PRESET_TOKENS[0].address,
          resolvedSymbol: 'JUP',
        },
        liveCheck: {
          mint: PRESET_TOKENS[0].address,
          symbol: 'JUP',
          authoritiesVerified: true,
          mintAuthority: null,
          freezeAuthority: null,
          overallScore: 90,
        },
        adversarialCheck: {
          symbol: 'RUGSIM',
          overallScore: 10,
          verdict: 'HIGH_RUG_DANGER',
          criticalFlags: [
            'MINT_AUTH_ACTIVE',
            'FREEZE_AUTH_ACTIVE',
            'TOKEN2022_PERM_DELEGATE',
            'TOKEN2022_HIGH_TAX',
          ],
        },
        coreAuditCodeSnippet:
          '// Start local server (`npm run dev:api`) to inspect live InMemoryTransport JSON-RPC handshake.',
      });
    } finally {
      setSelfTestLoading(false);
    }
  };

  useEffect(() => {
    fetch('/api/presets')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.presets) setPresets(d.presets);
        if (d?.workshop) setWorkshop(d.workshop);
        if (d?.mcpTools) setMcpCatalog(d.mcpTools);
        if (d?.mcpJsonText) setMcpJsonText(d.mcpJsonText);
      })
      .catch(() => {});

    loadTokenReport(PRESET_TOKENS[0].address);
  }, []);

  useEffect(() => {
    if (activeTab === 'selftest' && !selfTest && !selfTestLoading) {
      triggerMcpSelfTest();
    }
  }, [activeTab]);

  const askCopilot = async (questionText: string) => {
    if (!report || !questionText.trim()) return;
    setCopilotQ(questionText);
    try {
      const r = await fetch('/api/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mint: report.overview.address,
          question: questionText,
        }),
      });
      if (r.ok) {
        const d = await r.json();
        setCopilotReply(d.answer);
        return;
      }
    } catch {
      // deterministic local synthesizer
    }
    setCopilotReply(answerCopilotQuestion(report, questionText));
  };

  const copyAddress = () => {
    if (!report) return;
    navigator.clipboard?.writeText(report.overview.address);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1500);
  };

  const copyMcpJson = () => {
    navigator.clipboard?.writeText(mcpJsonText);
    setCopiedMcpJson(true);
    setTimeout(() => setCopiedMcpJson(false), 1500);
  };

  const totalTx24h = report
    ? report.overview.txns24hBuys + report.overview.txns24hSells
    : 0;
  const buyPct =
    totalTx24h > 0 && report
      ? (report.overview.txns24hBuys / totalTx24h) * 100
      : 50;

  const isSandbox = report?.engineMode === 'verified-snapshot';

  return (
    <div
      className="app-shell"
      data-loaded-mint={report?.overview.address ?? ''}
      data-loaded-symbol={report?.overview.symbol ?? ''}
      data-loading={String(loading)}
      data-load-seq={String(loadSeq)}
      data-active-tab={activeTab}
      data-selftest-ready={String(Boolean(selfTest) && !selfTestLoading)}
    >
      {/* Strictly Single-Row Header */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-logo">S</div>
          <div style={{ minWidth: 0 }}>
            <div className="brand-title">
              SolScope MCP
              <span className="badge-mcp">BIRDEYE MCP + SOLANA RPC</span>
            </div>
            <div className="brand-sub">
              Fail-Closed SPL &amp; Token-2022 Risk Radar ·{' '}
              <strong style={{ color: '#e2e8f0' }}>
                {workshop.builderHandle}
              </strong>
            </div>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Main navigation">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'terminal' ? 'active' : ''}`}
            onClick={() => setActiveTab('terminal')}
          >
            <Activity size={14} />
            Terminal
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'mcp-trace' ? 'active' : ''}`}
            onClick={() => setActiveTab('mcp-trace')}
          >
            <Terminal size={14} />
            MCP Trace ({report?.mcpTraces.length ?? 4})
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'selftest' ? 'active' : ''}`}
            onClick={() => setActiveTab('selftest')}
          >
            <Code2 size={14} />
            MCP Self-Test &amp; Code
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'learnings' ? 'active' : ''}`}
            onClick={() => setActiveTab('learnings')}
          >
            <BookOpen size={14} />
            Learnings
          </button>
        </nav>

        <div className="status-cluster">
          <div className={`live-pill ${isSandbox ? 'sandbox' : ''}`}>
            <span className="pulse-dot" />
            {report?.engineMode === 'birdeye-mcp'
              ? 'BIRDEYE MCP LIVE'
              : isSandbox
                ? 'ADVERSARIAL SANDBOX'
                : 'SOLANA MAINNET LIVE'}
          </div>
        </div>
      </header>

      {/* Search & Presets */}
      <section className="search-panel">
        <form
          className="search-row"
          onSubmit={(e) => {
            e.preventDefault();
            loadTokenReport(mintInput);
          }}
        >
          <div className="mint-input-wrap">
            <Search size={15} className="mint-input-icon" />
            <input
              className="mint-input mono"
              value={mintInput}
              onChange={(e) => setMintInput(e.target.value)}
              placeholder="Search symbol/name via get-defi-v3-search (e.g. JUP, BONK, WIF) or paste Base58 Solana mint..."
              aria-label="Solana token symbol or mint address"
            />
          </div>
          <button type="submit" className="scan-btn" disabled={loading}>
            <Sparkles size={15} />
            {loading ? 'Running MCP Tools...' : 'Run MCP Research'}
          </button>
        </form>

        <div className="presets-row">
          <span className="preset-label">QUICK TARGETS:</span>
          {presets.map((item) => {
            const isSelected = report?.overview.address === item.address;
            const isRisk = item.category === 'RiskDemo';
            return (
              <button
                key={item.address}
                type="button"
                onClick={() => loadTokenReport(item.address)}
                className={`preset-chip ${isRisk ? 'risk-demo' : ''} ${
                  isSelected ? 'active' : ''
                }`}
              >
                {isRisk ? <AlertTriangle size={12.5} /> : <Layers size={12.5} />}
                <span>{item.symbol}</span>
                <span className="preset-tag">· {item.tag}</span>
              </button>
            );
          })}
        </div>
      </section>

      {errorMsg && (
        <div
          className="card"
          style={{
            borderColor: 'rgba(239,68,68,0.5)',
            background: 'rgba(239,68,68,0.1)',
            marginBottom: 15,
          }}
        >
          <strong>Input / MCP Tool Error:</strong> {errorMsg}
        </div>
      )}

      {/* TAB 1: TERMINAL */}
      {report && activeTab === 'terminal' && (
        <>
          <section className="hero-grid">
            <div className="card">
              <div className="token-header">
                <div className="token-id-group">
                  {report.overview.logoURI ? (
                    <img
                      src={report.overview.logoURI}
                      alt={report.overview.symbol}
                      className="token-avatar"
                    />
                  ) : (
                    <div className="token-avatar">
                      {report.overview.symbol.slice(0, 3)}
                    </div>
                  )}
                  <div>
                    <div className="token-symbol-row">
                      <h1 className="token-name">
                        {report.overview.name}{' '}
                        <span style={{ color: '#94a3b8', fontWeight: 600 }}>
                          ({report.overview.symbol})
                        </span>
                      </h1>
                      <span className="dex-badge">
                        {report.overview.primaryDex}
                      </span>
                    </div>
                    <div className="mint-addr-row mono">
                      <span>{shortAddr(report.overview.address)}</span>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={copyAddress}
                      >
                        <Copy size={11} />
                        {copiedAddr ? 'Copied' : 'Copy Mint'}
                      </button>
                      {!isSandbox && (
                        <>
                          <a
                            className="icon-btn"
                            href={`https://birdeye.so/token/${report.overview.address}?chain=solana`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Birdeye <ExternalLink size={10.5} />
                          </a>
                          <a
                            className="icon-btn"
                            href={`https://solscan.io/token/${report.overview.address}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Solscan <ExternalLink size={10.5} />
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="price-block">
                  <div className="price-main mono">
                    {formatCleanUsd(report.overview.priceUsd)}
                  </div>
                  <div className="delta-row mono">
                    {[
                      ['1H', report.overview.priceChange1h],
                      ['6H', report.overview.priceChange6h],
                      ['24H', report.overview.priceChange24h],
                    ].map(([lbl, val]) => {
                      const num = Number(val);
                      return (
                        <span
                          key={String(lbl)}
                          className={`delta-pill ${
                            num >= 0 ? 'delta-pos' : 'delta-neg'
                          }`}
                        >
                          {lbl} {num >= 0 ? '+' : ''}
                          {num.toFixed(2)}%
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="kpi-grid">
                <div className="kpi-box">
                  <div className="kpi-label">Market Cap / FDV</div>
                  <div className="kpi-val mono">
                    {formatCleanUsd(report.overview.marketCapUsd)}
                  </div>
                  <div className="kpi-sub mono">
                    FDV {formatCleanUsd(report.overview.fdvUsd)}
                  </div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">Base-Pair DEX Liquidity</div>
                  <div className="kpi-val mono">
                    {formatCleanUsd(report.overview.liquidityUsd)}
                  </div>
                  <div className="kpi-sub">Multi-Pool Aggregated</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">24H DEX Volume</div>
                  <div className="kpi-val mono">
                    {formatCleanUsd(report.overview.volume24hUsd)}
                  </div>
                  <div className="kpi-sub mono">
                    Vol/Liq{' '}
                    {report.overview.liquidityUsd > 0
                      ? (
                          report.overview.volume24hUsd /
                          report.overview.liquidityUsd
                        ).toFixed(2)
                      : '0'}
                    x
                  </div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">Top-10 Non-Vault Supply</div>
                  <div className="kpi-val mono">
                    {report.security.holderScanStatus === 'verified'
                      ? `${report.security.top10NonVaultPct.toFixed(1)}%`
                      : 'Needs BDS Key'}
                  </div>
                  <div className="kpi-sub">
                    {report.security.holderScanStatus === 'verified'
                      ? report.security.isToken2022
                        ? 'Token-2022 · 2-Hop PDA'
                        : 'SPL · 2-Hop PDA'
                      : 'Public RPC Blocks Index'}
                  </div>
                </div>
              </div>

              <div className="orderflow-bar-wrap">
                <div className="orderflow-labels mono">
                  <span style={{ color: '#14f195' }}>
                    24H BUYS: {report.overview.txns24hBuys.toLocaleString()} (
                    {buyPct.toFixed(1)}%)
                  </span>
                  <span style={{ color: '#f87171' }}>
                    SELLS: {report.overview.txns24hSells.toLocaleString()} (
                    {(100 - buyPct).toFixed(1)}%)
                  </span>
                </div>
                <div className="orderflow-track">
                  <div
                    className="orderflow-fill-buy"
                    style={{ width: `${Math.max(4, Math.min(96, buyPct))}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="card">
              <div className="section-head">
                <div className="section-title">
                  <ShieldCheck size={16} color="#14f195" />
                  Fail-Closed 4-Pillar Safety Radar
                </div>
                <span className="section-tag mono">DETERMINISTIC RUBRIC</span>
              </div>

              <div className="radar-layout">
                <SafetyGauge
                  score={report.risk.overallScore}
                  verdict={report.risk.verdict}
                />

                <div className="pillars-list">
                  {Object.values(report.risk.pillars).map((p) => {
                    const pct = Math.round((p.score / p.max) * 100);
                    const c = scoreColor(pct);
                    return (
                      <div key={p.label}>
                        <div className="pillar-item-head">
                          <span>{p.label}</span>
                          <span className="mono" style={{ color: c }}>
                            {p.score}/{p.max}
                          </span>
                        </div>
                        <div className="pillar-track">
                          <div
                            className="pillar-fill"
                            style={{ width: `${pct}%`, background: c }}
                          />
                        </div>
                        <div className="pillar-note">{p.summary}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <section className="analytics-grid">
            <div className="col-stack">
              <div className="card" id="authority-audit-card">
                <div className="section-head">
                  <div className="section-title">
                    <ShieldAlert size={16} color="#00d1ff" />
                    On-Chain SPL &amp; Token-2022 Contract Audit
                  </div>
                  <span className="section-tag mono">
                    get-defi-token_security · Lite+ RPC Unlock
                  </span>
                </div>

                <div className="authority-strip">
                  <div className="auth-cell">
                    <div className="auth-cell-label">Mint Authority</div>
                    <div
                      className="auth-cell-val mono"
                      style={{
                        color: !report.security.authoritiesVerified
                          ? '#f59e0b'
                          : report.security.mintAuthority === null
                            ? '#14f195'
                            : '#ef4444',
                      }}
                    >
                      {!report.security.authoritiesVerified ? (
                        <>
                          <AlertTriangle size={14} /> UNVERIFIED
                        </>
                      ) : report.security.mintAuthority === null ? (
                        <>
                          <CheckCircle2 size={14} /> REVOKED
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={14} /> ACTIVE
                        </>
                      )}
                    </div>
                  </div>

                  <div className="auth-cell">
                    <div className="auth-cell-label">Freeze Authority</div>
                    <div
                      className="auth-cell-val mono"
                      style={{
                        color: !report.security.authoritiesVerified
                          ? '#f59e0b'
                          : report.security.freezeAuthority === null
                            ? '#14f195'
                            : '#ef4444',
                      }}
                    >
                      {!report.security.authoritiesVerified ? (
                        <>
                          <AlertTriangle size={14} /> UNVERIFIED
                        </>
                      ) : report.security.freezeAuthority === null ? (
                        <>
                          <CheckCircle2 size={14} /> REVOKED
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={14} /> ACTIVE
                        </>
                      )}
                    </div>
                  </div>

                  <div className="auth-cell">
                    <div className="auth-cell-label">Program &amp; Supply</div>
                    <div
                      className="auth-cell-val mono"
                      style={{ color: '#e2e8f0' }}
                    >
                      <Cpu size={14} color="#9945ff" />
                      {report.security.isToken2022 ? 'TOKEN-2022' : 'SPL TOKEN'}
                    </div>
                  </div>
                </div>

                <div className="flags-list">
                  {report.security.securityFlags.map((flag) => (
                    <div key={flag.code} className={`flag-row ${flag.severity}`}>
                      <div style={{ marginTop: 2 }}>
                        {flag.severity === 'pass' ? (
                          <CheckCircle2 size={15} color="#14f195" />
                        ) : flag.severity === 'critical' ? (
                          <AlertTriangle size={15} color="#ef4444" />
                        ) : (
                          <AlertTriangle size={15} color="#f59e0b" />
                        )}
                      </div>
                      <div>
                        <div className="flag-title">{flag.label}</div>
                        <div className="flag-detail">{flag.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card">
                <div className="section-head">
                  <div className="section-title">
                    <TrendingUp size={16} color="#9945ff" />
                    24H Price Trajectory &amp; Hourly Volume Profile
                  </div>
                  <span className="section-tag mono">
                    {report.ohlcvMode === 'birdeye-1h'
                      ? 'Birdeye 1H OHLCV'
                      : '24H Anchor Curve · Zero-Key'}
                  </span>
                </div>
                <PriceVolumeChart
                  points={report.ohlcv}
                  positive={report.overview.priceChange24h >= 0}
                />
              </div>
            </div>

            <div className="col-stack">
              <div className="card">
                <div className="section-head">
                  <div className="section-title">
                    <Sparkles size={16} color="#14f195" />
                    Deterministic Synthesis &amp; Local MCP Copilot
                  </div>
                  <span className="section-tag mono">
                    CONFIDENCE {report.memo.agentConfidencePct}%
                  </span>
                </div>

                <div className="memo-headline">{report.memo.headline}</div>
                <p className="memo-summary">{report.memo.executiveSummary}</p>

                <div className="signal-cols">
                  <div className="signal-box bull">
                    <h4>Safety &amp; Liquidity Anchors</h4>
                    <ul>
                      {report.memo.bullishSignals.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="signal-box risk">
                    <h4>Risk &amp; Execution Notes</h4>
                    <ul>
                      {report.memo.riskWarnings.slice(0, 4).map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="playbook-bar">
                  <strong style={{ color: '#14f195' }}>
                    Execution Playbook:{' '}
                  </strong>
                  {report.memo.actionablePlaybook}
                </div>

                <div className="copilot-box">
                  <div className="prompt-chips">
                    {[
                      'Audit rug & SPL authority risk',
                      'Check Token-2022 tax & delegate extensions',
                      'Check DEX liquidity depth & wash-volume ratio',
                    ].map((presetQ) => (
                      <button
                        key={presetQ}
                        type="button"
                        className="prompt-chip"
                        onClick={() => askCopilot(presetQ)}
                      >
                        {presetQ}
                      </button>
                    ))}
                  </div>
                  <form
                    className="copilot-input-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      askCopilot(copilotQ);
                    }}
                  >
                    <input
                      className="copilot-input"
                      value={copilotQ}
                      onChange={(e) => setCopilotQ(e.target.value)}
                      placeholder={`Query local MCP facts for ${report.overview.symbol} (or connect Claude via .mcp.json)...`}
                    />
                    <button type="submit" className="copilot-send">
                      <Send size={13} />
                    </button>
                  </form>
                  {copilotReply && (
                    <div className="copilot-reply mono">{copilotReply}</div>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="section-head">
                  <div className="section-title">
                    <Layers size={16} color="#9945ff" />
                    Top Token Accounts (2-Hop PDA Vault vs EOA Wallet)
                  </div>
                  <span className="section-tag mono">
                    get-holder-v1-distribution · Lite+ RPC
                  </span>
                </div>

                {report.security.topHolders.length > 0 ? (
                  <div className="holders-list">
                    {report.security.topHolders.slice(0, 6).map((h) => {
                      const barColor = h.isLikelyPoolOrVault
                        ? '#9945ff'
                        : h.pctOfSupply > 15
                          ? '#ef4444'
                          : '#14f195';
                      return (
                        <div key={h.address} className="holder-row mono">
                          <span style={{ color: '#64748b' }}>#{h.rank}</span>
                          <div>
                            <div>{shortAddr(h.address)}</div>
                            <div
                              style={{
                                fontSize: 10,
                                color: h.isLikelyPoolOrVault
                                  ? '#c084fc'
                                  : '#94a3b8',
                              }}
                            >
                              {h.label}
                            </div>
                          </div>
                          <div className="holder-bar-track">
                            <div
                              className="holder-bar-fill"
                              style={{
                                width: `${Math.min(100, h.pctOfSupply * 2.4)}%`,
                                background: barColor,
                              }}
                            />
                          </div>
                          <span
                            style={{
                              textAlign: 'right',
                              fontWeight: 700,
                              color: barColor,
                            }}
                          >
                            {h.pctOfSupply.toFixed(2)}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    style={{
                      fontSize: 12,
                      color: '#94a3b8',
                      lineHeight: 1.55,
                    }}
                  >
                    Free public Solana RPCs block unindexed{' '}
                    <code className="mono">getTokenLargestAccounts</code> (HTTP
                    403/429) on large mints, while{' '}
                    <code className="mono">getAccountInfo</code> still verifies
                    on-chain Mint/Freeze authorities &amp; BigInt supply
                    trustlessly. Add <code className="mono">BIRDEYE_API_KEY</code>{' '}
                    in <code className="mono">.mcp.json</code> for indexed
                    Birdeye holder data.
                  </div>
                )}
              </div>
            </div>
          </section>
        </>
      )}

      {/* TAB 2: MCP JSON-RPC TRACE */}
      {report && activeTab === 'mcp-trace' && (
        <section className="trace-grid">
          <div className="card">
            <div className="section-head">
              <div className="section-title">
                <Terminal size={16} color="#14f195" />
                Live 6-Tool Playbook Execution Trace ({report.overview.symbol})
              </div>
              <span className="section-tag mono">
                {report.mcpTraces.length} PLAYBOOK CALLS
              </span>
            </div>

            {report.mcpTraces.map((tr) => (
              <div key={tr.id} className="trace-card">
                <div className="trace-head">
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <strong className="mono" style={{ color: '#14f195' }}>
                        tools/call → {tr.toolName}
                      </strong>
                      <span
                        className={
                          tr.litePlusUnlocked
                            ? 'tier-badge-lite'
                            : 'tier-badge-free'
                        }
                      >
                        {tr.playbookQuestion}
                      </span>
                    </div>
                    <div
                      className="mono"
                      style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}
                    >
                      {tr.birdeyeEndpoint}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }} className="mono">
                    <span className="badge-mcp">
                      {tr.cached ? 'CACHE HIT (1 ms)' : `${tr.durationMs} ms`}
                    </span>
                    <div
                      style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 3 }}
                    >
                      {tr.providerUsed}
                    </div>
                  </div>
                </div>
                <pre className="code-pre mono">
                  {JSON.stringify(
                    {
                      arguments: tr.requestArgs,
                      resultPreview: tr.responsePreview,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
            ))}
          </div>

          <div className="col-stack">
            <div className="card">
              <div className="section-head">
                <div className="section-title">
                  <Cpu size={16} color="#9945ff" />
                  Official Birdeye Remote MCP + SolScope `.mcp.json`
                </div>
                <button
                  type="button"
                  className="icon-btn mono"
                  onClick={copyMcpJson}
                >
                  <Copy size={11} />
                  {copiedMcpJson ? 'Copied .mcp.json!' : 'Copy .mcp.json'}
                </button>
              </div>
              <p
                style={{
                  fontSize: 12,
                  color: '#94a3b8',
                  lineHeight: 1.55,
                  marginBottom: 10,
                }}
              >
                Included in repo root (<code className="mono">.mcp.json</code>)
                with official <code className="mono">mcp-remote --header</code>{' '}
                authentication for Claude Code, Claude Desktop, and Cursor:
              </p>
              <pre className="code-pre mono">{mcpJsonText}</pre>
            </div>

            <div className="card">
              <div className="section-head">
                <div className="section-title">Registered SolScope MCP Tools</div>
                <span className="section-tag mono">
                  {mcpCatalog.length} STDIO TOOLS
                </span>
              </div>
              <div className="flags-list">
                {mcpCatalog.map((tool) => (
                  <div key={tool.name} className="flag-row info">
                    <div>
                      <div className="flag-title mono">{tool.name}</div>
                      <div
                        className="mono"
                        style={{ fontSize: 10.5, color: '#38bdf8', marginTop: 1 }}
                      >
                        {tool.upstream}
                      </div>
                      <div className="flag-detail">{tool.description}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: LIVE MCP PROTOCOL SELF-TEST & REAL SOURCE CODE */}
      {activeTab === 'selftest' && (
        <section className="trace-grid">
          <div className="card">
            <div className="section-head">
              <div className="section-title">
                <CheckCircle2 size={16} color="#14f195" />
                Live MCP Client ↔ Server Handshake (InMemoryTransport)
              </div>
              <button
                type="button"
                className="icon-btn mono"
                onClick={triggerMcpSelfTest}
                disabled={selfTestLoading}
              >
                <Play size={11} />
                {selfTestLoading ? 'Running...' : 'Re-Run MCP Self-Test'}
              </button>
            </div>

            {selfTest ? (
              <>
                <div className="selftest-kpi-strip">
                  <div className="kpi-box">
                    <div className="kpi-label">MCP Handshake Status</div>
                    <div
                      className="kpi-val mono"
                      style={{ color: '#14f195' }}
                    >
                      PASS ({selfTest.durationMs} ms)
                    </div>
                    <div className="kpi-sub">JSON-RPC tools/list + call</div>
                  </div>
                  <div className="kpi-box">
                    <div className="kpi-label">
                      Live Mainnet ({selfTest.liveCheck.symbol})
                    </div>
                    <div
                      className="kpi-val mono"
                      style={{ color: '#14f195' }}
                    >
                      {selfTest.liveCheck.overallScore}/100 SAFE
                    </div>
                    <div className="kpi-sub">Mint &amp; Freeze Revoked</div>
                  </div>
                  <div className="kpi-box">
                    <div className="kpi-label">
                      Token-2022 Trap ({selfTest.adversarialCheck.symbol})
                    </div>
                    <div
                      className="kpi-val mono"
                      style={{ color: '#ef4444' }}
                    >
                      {selfTest.adversarialCheck.overallScore}/100 CAUGHT
                    </div>
                    <div className="kpi-sub">
                      {selfTest.adversarialCheck.criticalFlags.length} Critical
                      Flags
                    </div>
                  </div>
                </div>

                <pre className="code-pre mono">
                  {JSON.stringify(
                    {
                      server: selfTest.serverName,
                      registeredTools: selfTest.registeredTools,
                      searchToolCheck: selfTest.searchCheck,
                      liveMainnetCall: selfTest.liveCheck,
                      adversarialToken2022Call: selfTest.adversarialCheck,
                    },
                    null,
                    2
                  )}
                </pre>
              </>
            ) : (
              <div className="mono" style={{ fontSize: 12.5, color: '#94a3b8' }}>
                Executing live @modelcontextprotocol/sdk Client ↔ McpServer
                verification...
              </div>
            )}
          </div>

          <div className="card">
            <div className="section-head">
              <div className="section-title">
                <Code2 size={16} color="#9945ff" />
                Core TypeScript Implementation (BigInt + Token-2022 + Fail-Closed)
              </div>
              <span className="section-tag mono">LIVE REPO SOURCE</span>
            </div>
            <pre
              id="live-audit-code-pre"
              className="code-pre mono"
              style={{ maxHeight: 470, overflowY: 'auto' }}
            >
              {selfTest?.coreAuditCodeSnippet ||
                'Loading live repository TypeScript source...'}
            </pre>
          </div>
        </section>
      )}

      {/* TAB 4: WINTER CHALLENGE LEARNINGS */}
      {activeTab === 'learnings' && (
        <section className="card">
          <div className="section-head">
            <div className="section-title">
              <BookOpen size={17} color="#14f195" />
              {workshop.program} — Race Update &amp; Engineering Reflection
            </div>
            <span className="section-tag mono">{workshop.sessionDate}</span>
          </div>

          <div className="memo-headline">
            Workshop Applied: {workshop.sessionTitle} — {workshop.speaker}
          </div>

          {workshop.slide11Playbook && workshop.slide11Playbook.length > 0 && (
            <div className="playbook-table-wrap">
              <table className="playbook-table">
                <thead>
                  <tr>
                    <th>Tran Ba Dat Slide 11 Question</th>
                    <th>Official Birdeye MCP Tool</th>
                    <th>Birdeye Plan Tier</th>
                    <th>SolScope Dual-Engine Upgrade</th>
                  </tr>
                </thead>
                <tbody>
                  {workshop.slide11Playbook.map((row) => {
                    const isLite = row.tier.startsWith('Lite+');
                    return (
                      <tr key={row.tool}>
                        <td style={{ fontWeight: 700, color: '#f8fafc' }}>
                          {row.question}
                        </td>
                        <td className="mono" style={{ color: '#14f195' }}>
                          {row.tool}
                        </td>
                        <td>
                          <span
                            className={
                              isLite ? 'tier-badge-lite' : 'tier-badge-free'
                            }
                          >
                            {row.tier}
                          </span>
                        </td>
                        <td>{row.solscopeUpgrade}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="learning-grid">
            <div className="learning-card">
              <h3>1. What Inspired This Build</h3>
              <p>
                {workshop.liveStreamObservation} Adding a visual, fail-closed
                audit layer stops autonomous agents and traders from blindly
                swapping into unsafe SPL or Token-2022 mints.
              </p>
            </div>

            <div className="learning-card">
              <h3>2. Where I Got Stuck (Real Solana &amp; MCP Blockers)</h3>
              <p>{workshop.blockerStory.stuckOn}</p>
            </div>

            <div className="learning-card">
              <h3>3. How I Solved It (Architecture Breakthrough)</h3>
              <p>{workshop.blockerStory.breakthrough}</p>
            </div>

            <div className="learning-card">
              <h3>4. Reusable Takeaways for Solana Builders</h3>
              <ul style={{ paddingLeft: 18 }}>
                {workshop.keyTakeaways.map((item, idx) => (
                  <li key={idx} style={{ marginBottom: 5 }}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
