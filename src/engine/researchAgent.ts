import { fetchTokenResearchBundle } from './birdeyeAdapter.ts';
import { scoreTokenRisk } from './riskScorer.ts';
import { formatCleanUsd } from './copilot.ts';
export { answerCopilotQuestion, formatCleanUsd } from './copilot.ts';
import type {
  AiResearchMemo,
  FullTokenResearchReport,
  RiskBreakdown,
  TokenOverviewData,
  TokenSecurityData,
} from '../types/research.ts';

export function synthesizeMemo(
  overview: TokenOverviewData,
  security: TokenSecurityData,
  risk: RiskBreakdown
): AiResearchMemo {
  const bullishSignals: string[] = [];
  const riskWarnings: string[] = [];

  if (
    security.authoritiesVerified &&
    security.mintAuthority === null &&
    security.freezeAuthority === null
  ) {
    bullishSignals.push(
      'Both SPL Mint and Freeze authorities are permanently revoked on-chain.'
    );
  }
  if (overview.liquidityUsd >= 250_000) {
    bullishSignals.push(
      `Deep aggregated DEX liquidity (${formatCleanUsd(overview.liquidityUsd)}) supports low-slippage execution.`
    );
  }
  if (
    security.holderScanStatus === 'verified' &&
    security.top10NonVaultPct <= 35
  ) {
    bullishSignals.push(
      `Balanced holder dispersion: top non-vault EOAs hold ${security.top10NonVaultPct.toFixed(1)}% of supply.`
    );
  }
  const totalTx = overview.txns24hBuys + overview.txns24hSells;
  const buyShare = totalTx > 0 ? overview.txns24hBuys / totalTx : 0.5;
  if (totalTx >= 500 && buyShare >= 0.25 && buyShare <= 0.85) {
    bullishSignals.push(
      `Active two-sided market flow with ${totalTx.toLocaleString()} swaps (${formatCleanUsd(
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
      'No institutional safety anchors passed; high-risk speculative profile.'
    );
  }

  const criticalLabels = security.securityFlags
    .filter((f) => f.severity === 'critical')
    .map((f) => f.label);

  const verdictHeadlineMap: Record<RiskBreakdown['verdict'], string> = {
    STRONG_FUNDAMENTALS: `${overview.symbol} passes on-chain authority & liquidity checks (${risk.overallScore}/100 Safety Score)`,
    WATCHLIST_CANDIDATE: `${overview.symbol} shows viable liquidity with moderate or unindexed notes (${risk.overallScore}/100)`,
    SPECULATIVE_CAUTION: `${overview.symbol} exhibits elevated risk or unverified state (${risk.overallScore}/100) — size strictly`,
    HIGH_RUG_DANGER: `CRITICAL ALERT: ${overview.symbol} triggers ${criticalLabels.length || 1} critical contract/market danger flags (${risk.overallScore}/100)`,
  };

  const dangerReasons =
    criticalLabels.length > 0
      ? criticalLabels.slice(0, 3).join('; ')
      : 'severe contract, concentration, or liquidity risk';

  const playbookMap: Record<RiskBreakdown['verdict'], string> = {
    STRONG_FUNDAMENTALS: `Suitable for standard Jupiter/Raydium routing. Monitor 1h volume expansion vs ${formatCleanUsd(
      overview.liquidityUsd
    )} pool depth and track whale movements via Birdeye MCP.`,
    WATCHLIST_CANDIDATE: `Keep on watchlist; use limit/TWAP orders to minimize slippage and configure BIRDEYE_API_KEY for indexed whale monitoring.`,
    SPECULATIVE_CAUTION: `Cap exposure strictly (<0.5% portfolio); verify Token-2022 extensions and LP lock status before execution.`,
    HIGH_RUG_DANGER: `DO NOT EXECUTE SWAPS. Triggered critical blockers: ${dangerReasons}.`,
  };

  const executiveSummary = `${overview.name} (${overview.symbol}) trades at ${formatCleanUsd(
    overview.priceUsd
  )} (${overview.priceChange24h >= 0 ? '+' : ''}${overview.priceChange24h.toFixed(
    2
  )}% 24h) with ${formatCleanUsd(overview.liquidityUsd)} DEX liquidity and ${formatCleanUsd(
    overview.marketCapUsd
  )} market cap. Deterministic 4-pillar pre-scoring rated this mint ${
    risk.overallScore
  }/100 (${risk.riskLevel.replace('_', ' ')}).`;

  return {
    headline: verdictHeadlineMap[risk.verdict],
    executiveSummary,
    bullishSignals,
    riskWarnings,
    actionablePlaybook: playbookMap[risk.verdict],
    agentConfidencePct:
      security.authoritiesVerified && security.holderScanStatus === 'verified'
        ? 96
        : security.authoritiesVerified
          ? 89
          : 68,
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
    ohlcvMode: bundle.ohlcvMode,
    overview: bundle.overview,
    security: bundle.security,
    ohlcv: bundle.ohlcv,
    risk,
    memo,
    mcpTraces: bundle.mcpTraces,
  };
}
