import { fetchTokenResearchBundle } from './birdeyeAdapter.ts';
import { scoreTokenRisk } from './riskScorer.ts';
export { answerCopilotQuestion } from './copilot.ts';
import type {
  AiResearchMemo,
  FullTokenResearchReport,
  RiskBreakdown,
  TokenOverviewData,
  TokenSecurityData,
} from '../types/research.ts';

function fmtUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(4)}`;
  return `$${n.toPrecision(4)}`;
}

function synthesizeMemo(
  overview: TokenOverviewData,
  security: TokenSecurityData,
  risk: RiskBreakdown
): AiResearchMemo {
  const bullishSignals: string[] = [];
  const riskWarnings: string[] = [];

  if (security.mintAuthority === null && security.freezeAuthority === null) {
    bullishSignals.push(
      'Both SPL Mint and Freeze authorities are permanently revoked on-chain.'
    );
  }
  if (overview.liquidityUsd >= 250_000) {
    bullishSignals.push(
      `Deep aggregated DEX liquidity (${fmtUsd(overview.liquidityUsd)}) supports low-slippage execution.`
    );
  }
  if (security.top10NonVaultPct > 0 && security.top10NonVaultPct <= 35) {
    bullishSignals.push(
      `Balanced holder dispersion: top non-vault wallets hold ${security.top10NonVaultPct.toFixed(1)}% of supply.`
    );
  }
  const totalTx = overview.txns24hBuys + overview.txns24hSells;
  const buyShare = totalTx > 0 ? overview.txns24hBuys / totalTx : 0.5;
  if (totalTx >= 500 && buyShare >= 0.25 && buyShare <= 0.85) {
    bullishSignals.push(
      `Active two-sided market flow with ${totalTx.toLocaleString()} swaps (${fmtUsd(
        overview.volume24hUsd
      )} 24h volume).`
    );
  }

  for (const flag of security.securityFlags) {
    if (flag.severity === 'critical' || flag.severity === 'warn') {
      riskWarnings.push(`${flag.label}: ${flag.detail}`);
    }
  }

  if (overview.priceChange24h <= -15) {
    riskWarnings.push(
      `Sharp 24h drawdown (${overview.priceChange24h.toFixed(1)}%) — wait for hourly base stabilization.`
    );
  } else if (overview.priceChange24h >= 45) {
    riskWarnings.push(
      `Extended +${overview.priceChange24h.toFixed(1)}% 24h rally — elevated mean-reversion pullback risk.`
    );
  }

  if (riskWarnings.length === 0) {
    riskWarnings.push(
      'No critical smart-contract red flags detected; standard Solana market volatility still applies.'
    );
  }
  if (bullishSignals.length === 0) {
    bullishSignals.push(
      'High-volatility speculative structure; no institutional safety anchors passed.'
    );
  }

  const verdictHeadlineMap: Record<RiskBreakdown['verdict'], string> = {
    STRONG_FUNDAMENTALS: `${overview.symbol} passes on-chain authority & liquidity checks (${risk.overallScore}/100 Safety Score)`,
    WATCHLIST_CANDIDATE: `${overview.symbol} shows viable market liquidity with moderate concentration notes (${risk.overallScore}/100)`,
    SPECULATIVE_CAUTION: `${overview.symbol} exhibits elevated concentration or thin pool depth (${risk.overallScore}/100) — size strictly`,
    HIGH_RUG_DANGER: `CRITICAL ALERT: ${overview.symbol} triggers active authority / honeypot risk flags (${risk.overallScore}/100)`,
  };

  const playbookMap: Record<RiskBreakdown['verdict'], string> = {
    STRONG_FUNDAMENTALS: `Suitable for standard Jupiter/Raydium routing. Monitor 1h volume expansion vs ${fmtUsd(
      overview.liquidityUsd
    )} pool depth and track top treasury wallet movements via Birdeye MCP.`,
    WATCHLIST_CANDIDATE: `Keep on watchlist; use limit/TWAP orders to minimize slippage and set alerts on top-10 holder outflows.`,
    SPECULATIVE_CAUTION: `Cap exposure strictly (<0.5% portfolio); verify Token-2022 extensions and LP lock status before execution.`,
    HIGH_RUG_DANGER: `DO NOT EXECUTE SWAPS. Active Mint/Freeze authority combined with ${security.top10NonVaultPct.toFixed(
      1
    )}% insider concentration indicates severe rug-pull / freeze danger.`,
  };

  const executiveSummary = `${overview.name} (${overview.symbol}) trades at ${fmtUsd(
    overview.priceUsd
  )} (${overview.priceChange24h >= 0 ? '+' : ''}${overview.priceChange24h.toFixed(
    2
  )}% 24h) with ${fmtUsd(overview.liquidityUsd)} DEX liquidity and ${fmtUsd(
    overview.marketCapUsd
  )} market cap. Deterministic MCP security pre-scoring rated this mint ${
    risk.overallScore
  }/100 (${risk.riskLevel.replace('_', ' ')}).`;

  return {
    headline: verdictHeadlineMap[risk.verdict],
    executiveSummary,
    bullishSignals,
    riskWarnings,
    actionablePlaybook: playbookMap[risk.verdict],
    agentConfidencePct: security.topHolders.length > 0 ? 94 : 86,
  };
}

export async function runTokenResearchAgent(
  mintAddress: string,
  birdeyeApiKey?: string
): Promise<FullTokenResearchReport> {
  const bundle = await fetchTokenResearchBundle(mintAddress, birdeyeApiKey);
  const risk = scoreTokenRisk(bundle.overview, bundle.security);
  const memo = synthesizeMemo(bundle.overview, bundle.security, risk);

  return {
    generatedAt: new Date().toISOString(),
    engineMode: bundle.engineMode,
    overview: bundle.overview,
    security: bundle.security,
    ohlcv: bundle.ohlcv,
    risk,
    memo,
    mcpTraces: bundle.mcpTraces,
  };
}

