import type {
  RiskBreakdown,
  TokenOverviewData,
  TokenSecurityData,
} from '../types/research.ts';

export function scoreTokenRisk(
  overview: TokenOverviewData,
  security: TokenSecurityData
): RiskBreakdown {
  // Pillar 1: Authority & Contract Safety (0 - 30) — FAIL-CLOSED
  let authScore = 0;
  const authNotes: string[] = [];

  if (!security.authoritiesVerified) {
    authScore = 10;
    authNotes.push('RPC Unverified (Fail-Closed 10/30)');
  } else {
    if (security.mintAuthority === null) {
      authScore += 15;
      authNotes.push('Mint revoked');
    } else {
      authNotes.push('Mint ACTIVE (-15)');
    }

    if (security.freezeAuthority === null) {
      authScore += 13;
      authNotes.push('Freeze revoked');
    } else {
      authNotes.push('Freeze ACTIVE (-13)');
    }

    if (!security.isToken2022) {
      authScore += 2;
      authNotes.push('Standard SPL');
    } else {
      const ext = security.token2022Extensions;
      let clean2022 = true;
      if (ext?.hasPermanentDelegate) {
        authScore = Math.max(0, authScore - 18);
        authNotes.push('PermDelegate ACTIVE');
        clean2022 = false;
      }
      if (ext?.defaultAccountStateFrozen) {
        authScore = Math.max(0, authScore - 15);
        authNotes.push('DefaultFrozen ACTIVE');
        clean2022 = false;
      }
      if (ext?.transferFeeBps && ext.transferFeeBps >= 1000) {
        authScore = Math.max(0, authScore - 14);
        authNotes.push(`${(ext.transferFeeBps / 100).toFixed(0)}% Tax`);
        clean2022 = false;
      } else if (ext?.transferFeeBps && ext.transferFeeBps > 0) {
        authNotes.push(`Token-2022 (${(ext.transferFeeBps / 100).toFixed(1)}% fee)`);
        clean2022 = false;
      }
      if (clean2022) {
        authScore += 2;
        authNotes.push('Token-2022 Clean');
      }
    }
  }

  // Pillar 2: Holder Distribution (0 - 25)
  const conc = security.top10NonVaultPct;
  let holderScore = 15;
  let holderSummary = '';

  if (security.holderScanStatus !== 'verified') {
    holderScore = 15;
    holderSummary =
      'Public RPC blocks unindexed holder scan (HTTP 403/429); neutral 15/25 applied.';
  } else if (conc <= 20) {
    holderScore = 24;
    holderSummary = `Well-distributed supply (${conc.toFixed(1)}% in top non-vault EOA wallets).`;
  } else if (conc <= 35) {
    holderScore = 19;
    holderSummary = `Moderate top-holder concentration (${conc.toFixed(1)}% non-vault).`;
  } else if (conc <= 55) {
    holderScore = 12;
    holderSummary = `Elevated whale concentration (${conc.toFixed(1)}% held by top EOAs).`;
  } else {
    holderScore = Math.max(2, Math.round(25 - (conc - 40) * 0.5));
    holderSummary = `Critical insider concentration (${conc.toFixed(1)}% top non-vault supply).`;
  }

  // Pillar 3: Liquidity Depth & Vol/Liq Health (0 - 25)
  const liq = overview.liquidityUsd;
  const volLiq = liq > 0 ? overview.volume24hUsd / liq : 0;
  let liqScore = 0;
  if (liq >= 2_000_000) liqScore = 24;
  else if (liq >= 500_000) liqScore = 21;
  else if (liq >= 100_000) liqScore = 16;
  else if (liq >= 25_000) liqScore = 10;
  else liqScore = 3;

  if (volLiq > 40) {
    liqScore = Math.max(2, liqScore - 6);
  } else if (volLiq >= 0.15 && volLiq <= 12) {
    liqScore = Math.min(25, liqScore + 1);
  }

  const liqSummary =
    liq >= 100_000
      ? `$${formatCompact(liq)} pool depth across Solana DEXs (${volLiq.toFixed(2)}x Vol/Liq).`
      : `Thin $${formatCompact(liq)} liquidity (${volLiq.toFixed(1)}x Vol/Liq turnover) — high slippage risk.`;

  // Pillar 4: Market Structure & Orderflow Balance (0 - 20)
  const totalTx = overview.txns24hBuys + overview.txns24hSells;
  const buyRatio = totalTx > 0 ? overview.txns24hBuys / totalTx : 0.5;
  let mktScore = 12;

  if (totalTx > 500) mktScore += 3;
  if (buyRatio >= 0.35 && buyRatio <= 0.72) {
    mktScore += 4;
  } else if (buyRatio > 0.92 && totalTx > 100) {
    mktScore = Math.max(1, mktScore - 10);
  }

  const ageHours = overview.pairCreatedAt
    ? (Date.now() - overview.pairCreatedAt) / 3600_000
    : 720;
  if (ageHours >= 24 * 30) {
    mktScore = Math.min(20, mktScore + 1);
  } else if (ageHours < 24) {
    mktScore = Math.max(2, mktScore - 4);
  }

  const mktSummary = `24h Buy/Sell split ${(buyRatio * 100).toFixed(0)}% / ${(
    (1 - buyRatio) *
    100
  ).toFixed(0)}% (${totalTx.toLocaleString()} txns on ${overview.primaryDex.toUpperCase()}).`;

  let overallScore = authScore + holderScore + liqScore + mktScore;

  // Deterministic Fail-Closed Hard Caps
  const ext = security.token2022Extensions;
  if (!security.authoritiesVerified) {
    overallScore = Math.min(overallScore, 55);
  } else {
    if (
      (security.freezeAuthority !== null && security.mintAuthority !== null) ||
      ext?.hasPermanentDelegate ||
      ext?.defaultAccountStateFrozen
    ) {
      overallScore = Math.min(overallScore, 22);
    } else if (
      security.freezeAuthority !== null ||
      security.mintAuthority !== null ||
      (ext?.transferFeeBps != null && ext.transferFeeBps >= 1000)
    ) {
      overallScore = Math.min(overallScore, 42);
    }
  }

  overallScore = Math.max(0, Math.min(100, Math.round(overallScore)));

  let riskLevel: RiskBreakdown['riskLevel'] = 'MODERATE_RISK';
  let verdict: RiskBreakdown['verdict'] = 'WATCHLIST_CANDIDATE';

  if (overallScore >= 78) {
    riskLevel = 'LOW_RISK';
    verdict = 'STRONG_FUNDAMENTALS';
  } else if (overallScore >= 58) {
    riskLevel = 'MODERATE_RISK';
    verdict = 'WATCHLIST_CANDIDATE';
  } else if (overallScore >= 38) {
    riskLevel = 'ELEVATED_RISK';
    verdict = 'SPECULATIVE_CAUTION';
  } else {
    riskLevel = 'CRITICAL_RISK';
    verdict = 'HIGH_RUG_DANGER';
  }

  return {
    overallScore,
    riskLevel,
    verdict,
    pillars: {
      authoritySafety: {
        score: authScore,
        max: 30,
        label: 'Authority & Contract Safety',
        summary: authNotes.join(' · '),
      },
      holderDistribution: {
        score: holderScore,
        max: 25,
        label: 'Whale & Supply Distribution',
        summary: holderSummary,
      },
      liquidityDepth: {
        score: liqScore,
        max: 25,
        label: 'DEX Liquidity & Turnover',
        summary: liqSummary,
      },
      marketMomentum: {
        score: mktScore,
        max: 20,
        label: 'Orderflow & Pair Maturity',
        summary: mktSummary,
      },
    },
  };
}

function formatCompact(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return num.toFixed(0);
}
