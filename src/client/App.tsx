import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Layers,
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
  STATIC_MCP_TOOLS,
  STATIC_WORKSHOP_CONFIG,
  answerCopilotQuestion,
  runBrowserFallbackResearch,
} from './standaloneFallback.ts';
import type {
  FullTokenResearchReport,
  OhlcvPoint,
  PresetTokenItem,
  WorkshopTakeawaysConfig,
} from '../types/research.ts';

type ActiveTab = 'terminal' | 'mcp-trace' | 'learnings';

function formatUsd(val: number): string {
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000_000 >= 0.99 ? 1 : val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  if (val >= 1) return `$${val.toFixed(4)}`;
  if (val >= 0.001) return `$${val.toFixed(5)}`;
  return `$${val.toPrecision(4)}`;
}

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
  const radius = 56;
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
      <svg width="146" height="132" viewBox="0 0 146 132">
        <g transform="translate(73, 72) rotate(133)">
          <circle
            r={radius}
            cx={0}
            cy={0}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth={11}
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeLinecap="round"
          />
          <circle
            r={radius}
            cx={0}
            cy={0}
            fill="none"
            stroke={color}
            strokeWidth={11}
            strokeDasharray={`${filled} ${circumference}`}
            strokeLinecap="round"
            style={{
              filter: `drop-shadow(0 0 8px ${color}66)`,
              transition: 'stroke-dasharray 0.45s ease',
            }}
          />
        </g>
        <text
          x="73"
          y="69"
          textAnchor="middle"
          fill="#f8fafc"
          fontSize="30"
          fontWeight="800"
          fontFamily="JetBrains Mono, monospace"
        >
          {score}
        </text>
        <text
          x="73"
          y="89"
          textAnchor="middle"
          fill="#94a3b8"
          fontSize="11"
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
    const h = 210;
    const padX = 14;
    const topY = 18;
    const priceBottomY = 146;
    const volTopY = 162;
    const volBottomY = 196;

    const closes = points.map((p) => p.close);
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
      latestClose: closes[closes.length - 1],
      volBottomY,
    };
  }, [points]);

  if (!chartGeom) return null;
  const strokeColor = positive ? '#14f195' : '#ef4444';
  const activePoint =
    hoverIdx !== null ? chartGeom.coords[hoverIdx] : chartGeom.coords[chartGeom.coords.length - 1];

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 12,
          color: '#94a3b8',
          marginBottom: 8,
        }}
        className="mono"
      >
        <span>
          T-{activePoint.pt.label} UTC · Close:{' '}
          <strong style={{ color: '#f8fafc' }}>{formatUsd(activePoint.pt.close)}</strong> · Vol:{' '}
          <strong style={{ color: '#cbd5e1' }}>{formatUsd(activePoint.pt.volume)}</strong>
        </span>
        <span>
          24H Range: {formatUsd(chartGeom.minP)} — {formatUsd(chartGeom.maxP)}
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

        {[36, 74, 112, 146].map((gy) => (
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
          strokeWidth="2.5"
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
                hoverIdx === idx
                  ? strokeColor
                  : 'rgba(153, 69, 255, 0.34)'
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
              y1={14}
              y2={148}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="2 3"
            />
            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r={4.5}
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
  const [mintInput, setMintInput] = useState<string>(PRESET_TOKENS[0].address);
  const [report, setReport] = useState<FullTokenResearchReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState<boolean>(false);

  const [copilotQ, setCopilotQ] = useState<string>('');
  const [copilotReply, setCopilotReply] = useState<string>('');

  const loadTokenReport = async (mint: string) => {
    const clean = mint.trim();
    if (!clean) return;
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
      setReport(data);
      setCopilotReply(
        answerCopilotQuestion(data, 'Is this token safe from rug pulls?')
      );
    } catch {
      try {
        const fallbackData = await runBrowserFallbackResearch(clean);
        setReport(fallbackData);
        setCopilotReply(
          answerCopilotQuestion(
            fallbackData,
            'Is this token safe from rug pulls?'
          )
        );
      } catch (err2) {
        setErrorMsg(
          err2 instanceof Error ? err2.message : 'Failed to inspect token mint.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetch('/api/presets')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.presets) setPresets(d.presets);
        if (d?.workshop) setWorkshop(d.workshop);
        if (d?.mcpTools) setMcpCatalog(d.mcpTools);
      })
      .catch(() => {});

    loadTokenReport(PRESET_TOKENS[0].address);
  }, []);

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
      // use local deterministic synthesizer
    }
    setCopilotReply(answerCopilotQuestion(report, questionText));
  };

  const copyAddress = () => {
    if (!report) return;
    navigator.clipboard?.writeText(report.overview.address);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1600);
  };

  const totalTx24h = report
    ? report.overview.txns24hBuys + report.overview.txns24hSells
    : 0;
  const buyPct =
    totalTx24h > 0 && report
      ? (report.overview.txns24hBuys / totalTx24h) * 100
      : 50;

  return (
    <div className="app-shell">
      {/* Header */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-logo">S</div>
          <div>
            <div className="brand-title">
              SolScope MCP
              <span className="badge-mcp">BIRDEYE MCP + SOLANA RPC</span>
            </div>
            <div className="brand-sub">
              AI Token Research & Deterministic On-Chain Risk Radar · Built by{' '}
              <strong style={{ color: '#e2e8f0' }}>{workshop.builderHandle}</strong>
            </div>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Main navigation">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'terminal' ? 'active' : ''}`}
            onClick={() => setActiveTab('terminal')}
          >
            <Activity size={15} />
            AI Research Terminal
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'mcp-trace' ? 'active' : ''}`}
            onClick={() => setActiveTab('mcp-trace')}
          >
            <Terminal size={15} />
            MCP JSON-RPC Trace ({report?.mcpTraces.length ?? 4})
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'learnings' ? 'active' : ''}`}
            onClick={() => setActiveTab('learnings')}
          >
            <BookOpen size={15} />
            Winter Challenge Learnings
          </button>
        </nav>

        <div className="status-cluster">
          <div className="live-pill">
            <span className="pulse-dot" />
            {report?.engineMode === 'birdeye-mcp'
              ? 'BIRDEYE MCP LIVE'
              : report?.engineMode === 'verified-snapshot'
                ? 'ADVERSARIAL AUDIT SANDBOX'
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
            <Search size={16} className="mint-input-icon" />
            <input
              className="mint-input mono"
              value={mintInput}
              onChange={(e) => setMintInput(e.target.value)}
              placeholder="Paste any Solana SPL / Token-2022 mint address (e.g. JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN)..."
              aria-label="Solana token mint address"
            />
          </div>
          <button type="submit" className="scan-btn" disabled={loading}>
            <Sparkles size={16} />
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
                {isRisk ? <AlertTriangle size={13} /> : <Layers size={13} />}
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
            marginBottom: 18,
          }}
        >
          <strong>MCP Tool Error:</strong> {errorMsg}
        </div>
      )}

      {report && activeTab === 'terminal' && (
        <>
          {/* Hero Row */}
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
                      {report.engineMode !== 'verified-snapshot' && (
                        <>
                          <a
                            className="icon-btn"
                            href={`https://birdeye.so/token/${report.overview.address}?chain=solana`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Birdeye <ExternalLink size={11} />
                          </a>
                          <a
                            className="icon-btn"
                            href={`https://solscan.io/token/${report.overview.address}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Solscan <ExternalLink size={11} />
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="price-block">
                  <div className="price-main mono">
                    {formatUsd(report.overview.priceUsd)}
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
                    {formatUsd(report.overview.marketCapUsd)}
                  </div>
                  <div className="kpi-sub mono">
                    FDV {formatUsd(report.overview.fdvUsd)}
                  </div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">Aggregated DEX Liquidity</div>
                  <div className="kpi-val mono">
                    {formatUsd(report.overview.liquidityUsd)}
                  </div>
                  <div className="kpi-sub">Solana Multi-Pool Depth</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">24H DEX Volume</div>
                  <div className="kpi-val mono">
                    {formatUsd(report.overview.volume24hUsd)}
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
                    {report.security.topHolders.length > 0
                      ? `${report.security.top10NonVaultPct.toFixed(1)}%`
                      : 'RPC Verified'}
                  </div>
                  <div className="kpi-sub">
                    {report.security.isToken2022 ? 'Token-2022' : 'Standard SPL'}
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

            {/* Deterministic Risk Radar */}
            <div className="card">
              <div className="section-head">
                <div className="section-title">
                  <ShieldCheck size={17} color="#14f195" />
                  Deterministic MCP Safety Radar
                </div>
                <span className="section-tag mono">4-PILLAR RUBRIC</span>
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

          {/* Main 2-Column Deep Analytics */}
          <section className="analytics-grid">
            <div className="col-stack">
              {/* Price & Volume Chart */}
              <div className="card">
                <div className="section-head">
                  <div className="section-title">
                    <TrendingUp size={17} color="#9945ff" />
                    24H Price Trajectory & Hourly Volume Profile
                  </div>
                  <span className="section-tag mono">birdeye_ohlcv · 1H</span>
                </div>
                <PriceVolumeChart
                  points={report.ohlcv}
                  positive={report.overview.priceChange24h >= 0}
                />
              </div>

              {/* Security & SPL Authority Matrix */}
              <div className="card">
                <div className="section-head">
                  <div className="section-title">
                    <ShieldAlert size={17} color="#00d1ff" />
                    On-Chain SPL Authority & Contract Audit
                  </div>
                  <span className="section-tag mono">birdeye_token_security</span>
                </div>

                <div className="authority-strip">
                  <div className="auth-cell">
                    <div className="auth-cell-label">Mint Authority</div>
                    <div
                      className="auth-cell-val mono"
                      style={{
                        color:
                          report.security.mintAuthority === null
                            ? '#14f195'
                            : '#ef4444',
                      }}
                    >
                      {report.security.mintAuthority === null ? (
                        <>
                          <CheckCircle2 size={15} /> REVOKED
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={15} /> ACTIVE
                        </>
                      )}
                    </div>
                  </div>

                  <div className="auth-cell">
                    <div className="auth-cell-label">Freeze Authority</div>
                    <div
                      className="auth-cell-val mono"
                      style={{
                        color:
                          report.security.freezeAuthority === null
                            ? '#14f195'
                            : '#ef4444',
                      }}
                    >
                      {report.security.freezeAuthority === null ? (
                        <>
                          <CheckCircle2 size={15} /> REVOKED
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={15} /> ACTIVE
                        </>
                      )}
                    </div>
                  </div>

                  <div className="auth-cell">
                    <div className="auth-cell-label">Token Program</div>
                    <div className="auth-cell-val mono" style={{ color: '#e2e8f0' }}>
                      <Cpu size={15} color="#9945ff" />
                      {report.security.isToken2022 ? 'TOKEN-2022' : 'SPL TOKEN'}
                    </div>
                  </div>
                </div>

                <div className="flags-list">
                  {report.security.securityFlags.map((flag) => (
                    <div key={flag.code} className={`flag-row ${flag.severity}`}>
                      <div style={{ marginTop: 2 }}>
                        {flag.severity === 'pass' ? (
                          <CheckCircle2 size={16} color="#14f195" />
                        ) : flag.severity === 'critical' ? (
                          <AlertTriangle size={16} color="#ef4444" />
                        ) : (
                          <AlertTriangle size={16} color="#f59e0b" />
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
            </div>

            <div className="col-stack">
              {/* AI Research Agent Memo & Copilot */}
              <div className="card">
                <div className="section-head">
                  <div className="section-title">
                    <Sparkles size={17} color="#14f195" />
                    AI Research Agent Synthesis & Copilot
                  </div>
                  <span className="section-tag mono">
                    CONFIDENCE {report.memo.agentConfidencePct}%
                  </span>
                </div>

                <div className="memo-headline">{report.memo.headline}</div>
                <p className="memo-summary">{report.memo.executiveSummary}</p>

                <div className="signal-cols">
                  <div className="signal-box bull">
                    <h4>Bullish / Safety Anchors</h4>
                    <ul>
                      {report.memo.bullishSignals.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="signal-box risk">
                    <h4>Risk & Execution Notes</h4>
                    <ul>
                      {report.memo.riskWarnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="playbook-bar">
                  <strong style={{ color: '#14f195' }}>
                    Agent Execution Playbook:{' '}
                  </strong>
                  {report.memo.actionablePlaybook}
                </div>

                <div className="copilot-box">
                  <div className="prompt-chips">
                    {[
                      'Is this safe from rug-pulls & authority attacks?',
                      'Analyze top-10 whale holder concentration',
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
                      placeholder={`Ask SolScope MCP Copilot about ${report.overview.symbol}...`}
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

              {/* Top-10 Holder Distribution */}
              <div className="card">
                <div className="section-head">
                  <div className="section-title">
                    <Layers size={17} color="#9945ff" />
                    Top On-Chain Token Accounts (% of Total Supply)
                  </div>
                  <span className="section-tag mono">
                    birdeye_holder_distribution
                  </span>
                </div>

                {report.security.topHolders.length > 0 ? (
                  <div className="holders-list">
                    {report.security.topHolders.slice(0, 7).map((h) => {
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
                                fontSize: 10.5,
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
                      fontSize: 12.5,
                      color: '#94a3b8',
                      padding: '10px 4px',
                    }}
                  >
                    Public Solana RPC rate-limited{' '}
                    <code className="mono">getTokenLargestAccounts</code> on this
                    high-holder mint. Supply & Mint/Freeze authority states remain
                    verified on-chain via <code className="mono">getAccountInfo</code>.
                  </div>
                )}
              </div>
            </div>
          </section>
        </>
      )}

      {/* Tab 2: Live MCP JSON-RPC Trace & Client Config */}
      {report && activeTab === 'mcp-trace' && (
        <section className="trace-grid">
          <div className="card">
            <div className="section-head">
              <div className="section-title">
                <Terminal size={17} color="#14f195" />
                Live MCP Tool Execution Trace ({report.overview.symbol})
              </div>
              <span className="section-tag mono">MODEL CONTEXT PROTOCOL</span>
            </div>

            {report.mcpTraces.map((tr) => (
              <div key={tr.id} className="trace-card">
                <div className="trace-head">
                  <div>
                    <strong className="mono" style={{ color: '#14f195' }}>
                      tools/call → {tr.toolName}
                    </strong>
                    <div
                      className="mono"
                      style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}
                    >
                      {tr.birdeyeEndpoint}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }} className="mono">
                    <span className="badge-mcp">
                      {tr.cached ? 'CACHE HIT' : `${tr.durationMs} ms`}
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
                  <Cpu size={17} color="#9945ff" />
                  Connect Birdeye MCP & SolScope MCP Server
                </div>
                <span className="section-tag mono">.mcp.json</span>
              </div>
              <p
                style={{
                  fontSize: 12.5,
                  color: '#94a3b8',
                  lineHeight: 1.6,
                  marginBottom: 12,
                }}
              >
                Drop this configuration into Claude Desktop, Cursor, or Claude
                Code to combine Birdeye&apos;s official hosted MCP endpoint with
                SolScope&apos;s deterministic risk-scoring stdio MCP server:
              </p>
              <pre className="code-pre mono">{`{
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
}`}</pre>
            </div>

            <div className="card">
              <div className="section-head">
                <div className="section-title">Exposed MCP Tools</div>
                <span className="section-tag mono">{mcpCatalog.length} TOOLS</span>
              </div>
              <div className="flags-list">
                {mcpCatalog.map((tool) => (
                  <div key={tool.name} className="flag-row info">
                    <div>
                      <div className="flag-title mono">{tool.name}</div>
                      <div
                        className="mono"
                        style={{ fontSize: 11, color: '#38bdf8', marginTop: 2 }}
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

      {/* Tab 3: Winter Challenge Race Updates & Builder Reflection */}
      {activeTab === 'learnings' && (
        <section className="card">
          <div className="section-head">
            <div className="section-title">
              <BookOpen size={18} color="#14f195" />
              {workshop.program} — Race Update & Technical Reflection
            </div>
            <span className="section-tag mono">{workshop.sessionDate}</span>
          </div>

          <div className="memo-headline">
            Workshop Applied: {workshop.sessionTitle} — {workshop.speaker}
          </div>

          <div className="learning-grid">
            <div className="learning-card">
              <h3>1. What Inspired This Build</h3>
              <p>
                Joining Superteam Vietnam&apos;s Winter Challenge Live Build on
                the Birdeye MCP Server ({workshop.birdeyeMcpEndpoint}) showed
                how fast AI agents can query live Solana DEX and token data —
                and inspired building a dedicated visual risk radar so traders
                and autonomous agents never ape into unverified SPL contracts.
              </p>
            </div>

            <div className="learning-card">
              <h3>2. Where I Got Stuck (Real Blockers)</h3>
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
                  <li key={idx} style={{ marginBottom: 6 }}>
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
