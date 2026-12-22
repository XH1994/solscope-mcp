import type { FullTokenResearchReport } from '../types/research.ts';

function fmtUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(4)}`;
  return `$${n.toPrecision(4)}`;
}

export function answerCopilotQuestion(
  report: FullTokenResearchReport,
  question: string
): string {
  const q = question.toLowerCase();
  const { overview, security, risk } = report;

  if (
    q.includes('rug') ||
    q.includes('safe') ||
    q.includes('authority') ||
    q.includes('freeze') ||
    q.includes('mint')
  ) {
    const holderClause =
      security.topHolders.length > 0
        ? `Combined with ${security.top10NonVaultPct.toFixed(1)}% top-10 non-vault holder concentration, `
        : 'With on-chain SPL Mint & Freeze state verified via Solana RPC, ';
    return `[MCP Security Audit — ${overview.symbol}] Mint Authority is ${
      security.mintAuthority
        ? `ACTIVE (${security.mintAuthority.slice(0, 8)}...)`
        : 'REVOKED (null)'
    } and Freeze Authority is ${
      security.freezeAuthority
        ? `ACTIVE (${security.freezeAuthority.slice(0, 8)}...)`
        : 'REVOKED (null)'
    }. ${holderClause}SolScope assigns an Authority & Safety score of ${
      risk.pillars.authoritySafety.score
    }/30 and overall score ${risk.overallScore}/100 (${risk.verdict.replace(
      /_/g,
      ' '
    )}).`;
  }

  if (
    q.includes('whale') ||
    q.includes('holder') ||
    q.includes('supply') ||
    q.includes('concentration')
  ) {
    const top3 = security.topHolders
      .slice(0, 3)
      .map(
        (h) =>
          `#${h.rank} (${h.pctOfSupply}%${
            h.isLikelyPoolOrVault ? ', LP/Vault' : ''
          })`
      )
      .join(', ');
    return `[MCP Holder Distribution — ${overview.symbol}] Top 10 accounts hold ${security.top10HolderPct.toFixed(
      1
    )}% raw (${security.top10NonVaultPct.toFixed(
      1
    )}% excluding estimated LP vaults). Top 3 accounts: ${
      top3 || 'N/A'
    }. Pillar score: ${risk.pillars.holderDistribution.score}/25.`;
  }

  if (
    q.includes('liquid') ||
    q.includes('volume') ||
    q.includes('slippage') ||
    q.includes('pool')
  ) {
    const ratio =
      overview.liquidityUsd > 0
        ? (overview.volume24hUsd / overview.liquidityUsd).toFixed(2)
        : '0';
    return `[MCP Liquidity & Flow — ${overview.symbol}] Aggregated Solana DEX liquidity is ${fmtUsd(
      overview.liquidityUsd
    )} (primary venue: ${overview.primaryDex.toUpperCase()}) against ${fmtUsd(
      overview.volume24hUsd
    )} 24h volume (${ratio}x Vol/Liq turnover). 24h orderflow recorded ${overview.txns24hBuys.toLocaleString()} buys vs ${overview.txns24hSells.toLocaleString()} sells.`;
  }

  return `[SolScope MCP Summary — ${overview.symbol}] Trading at ${fmtUsd(
    overview.priceUsd
  )} (${overview.priceChange24h >= 0 ? '+' : ''}${overview.priceChange24h.toFixed(
    2
  )}% 24h), Market Cap ${fmtUsd(overview.marketCapUsd)}, Safety Score ${
    risk.overallScore
  }/100. Recommended action: ${report.memo.actionablePlaybook}`;
}
