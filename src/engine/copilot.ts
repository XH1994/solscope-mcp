import type { FullTokenResearchReport } from '../types/research.ts';

/**
 * Clean USD formatter safe across $0, sub-micro-cap meme prices ($0.00001842 without scientific notation),
 * millions ($995.00M without rounding corruption), and billions ($1.42B).
 */
export function formatCleanUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '$0.00';
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  if (val >= 1) return `$${val.toFixed(4)}`;
  if (val >= 0.001) return `$${val.toFixed(5)}`;
  if (val >= 0.000001) return `$${val.toFixed(8).replace(/0+$/, '')}`;
  return `$${val.toFixed(10).replace(/0+$/, '')}`;
}

export function answerCopilotQuestion(
  report: FullTokenResearchReport,
  question: string
): string {
  const q = question.toLowerCase();
  const { overview, security, risk } = report;

  if (
    q.includes('2022') ||
    q.includes('extension') ||
    q.includes('tax') ||
    q.includes('fee') ||
    q.includes('delegate')
  ) {
    if (!security.isToken2022) {
      return `[Token Program Audit — ${overview.symbol}] Standard SPL Token program verified on-chain (not Token-2022), so permanentDelegate and transferFeeConfig tax hooks do not exist on this mint.`;
    }
    const ext = security.token2022Extensions;
    return `[Token-2022 Extension Audit — ${overview.symbol}] Permanent Delegate: ${
      ext?.hasPermanentDelegate ? 'ACTIVE (CRITICAL)' : 'None'
    } · Transfer Fee: ${
      ext?.transferFeeBps ? `${(ext.transferFeeBps / 100).toFixed(2)}% (${ext.transferFeeBps} bps)` : '0%'
    } · Default Frozen: ${ext?.defaultAccountStateFrozen ? 'YES' : 'No'}.`;
  }

  if (
    q.includes('rug') ||
    q.includes('safe') ||
    q.includes('authority') ||
    q.includes('freeze') ||
    q.includes('mint')
  ) {
    if (!security.authoritiesVerified) {
      return `[Fail-Closed Security Guard — ${overview.symbol}] Solana RPC did not confirm mint account authorities. SolScope fails closed and caps safety score at ${risk.overallScore}/100 until verified.`;
    }
    const mintStatus = security.mintAuthority
      ? `ACTIVE (${security.mintAuthority.slice(0, 8)}...)`
      : 'REVOKED (null)';
    const freezeStatus = security.freezeAuthority
      ? `ACTIVE (${security.freezeAuthority.slice(0, 8)}...)`
      : 'REVOKED (null)';
    const holderClause =
      security.holderScanStatus === 'verified'
        ? `Top-10 non-vault EOA concentration is ${security.top10NonVaultPct.toFixed(1)}%. `
        : 'Mint & Freeze states verified directly via Solana RPC getAccountInfo. ';
    return `[MCP Security Audit — ${overview.symbol}] Mint Authority: ${mintStatus} · Freeze Authority: ${freezeStatus}. ${holderClause}Authority Pillar: ${risk.pillars.authoritySafety.score}/30 · Overall Safety: ${risk.overallScore}/100 (${risk.verdict.replace(/_/g, ' ')}).`;
  }

  if (
    q.includes('whale') ||
    q.includes('holder') ||
    q.includes('supply') ||
    q.includes('concentration') ||
    q.includes('vault') ||
    q.includes('pda')
  ) {
    if (security.holderScanStatus !== 'verified') {
      return `[Holder Index Status — ${overview.symbol}] Public Solana RPCs block unindexed getTokenLargestAccounts (HTTP 403/429). Configure BIRDEYE_API_KEY in .mcp.json or a dedicated Helius RPC to enable full 2-hop PDA vault vs EOA whale bars.`;
    }
    const top3 = security.topHolders
      .slice(0, 3)
      .map((h) => `#${h.rank} ${h.pctOfSupply}% (${h.label})`)
      .join(' · ');
    return `[2-Hop PDA & Holder Scan — ${overview.symbol}] Raw Top-10: ${security.top10HolderPct.toFixed(
      1
    )}% · Non-Vault EOA Concentration: ${security.top10NonVaultPct.toFixed(
      1
    )}%. Top accounts: ${top3 || 'N/A'}.`;
  }

  if (
    q.includes('liquid') ||
    q.includes('volume') ||
    q.includes('slippage') ||
    q.includes('pool') ||
    q.includes('dex')
  ) {
    const ratio =
      overview.liquidityUsd > 0
        ? (overview.volume24hUsd / overview.liquidityUsd).toFixed(2)
        : '0';
    return `[DEX Liquidity & Orderflow — ${overview.symbol}] Aggregated Solana DEX liquidity: ${formatCleanUsd(
      overview.liquidityUsd
    )} (primary: ${overview.primaryDex.toUpperCase()}) · 24h Volume: ${formatCleanUsd(
      overview.volume24hUsd
    )} (${ratio}x Vol/Liq). 24h swaps: ${overview.txns24hBuys.toLocaleString()} buys vs ${overview.txns24hSells.toLocaleString()} sells.`;
  }

  if (
    q.includes('mcp') ||
    q.includes('birdeye') ||
    q.includes('tool') ||
    q.includes('score') ||
    q.includes('chart') ||
    q.includes('price')
  ) {
    return `[MCP Pipeline — ${overview.symbol}] Chained ${report.mcpTraces.length} MCP tools (${report.engineMode}) · Price ${formatCleanUsd(
      overview.priceUsd
    )} (24h ${overview.priceChange24h >= 0 ? '+' : ''}${overview.priceChange24h.toFixed(
      2
    )}%) · 4-Pillar Score ${risk.overallScore}/100 (${
      risk.pillars.authoritySafety.score
    }/30 Auth, ${risk.pillars.holderDistribution.score}/25 Holders, ${
      risk.pillars.liquidityDepth.score
    }/25 Liquidity, ${risk.pillars.marketMomentum.score}/20 Orderflow).`;
  }

  return `[Local Deterministic Copilot — ${overview.symbol}] Price ${formatCleanUsd(
    overview.priceUsd
  )}, Liquidity ${formatCleanUsd(overview.liquidityUsd)}, Safety Score ${
    risk.overallScore
  }/100. Playbook: ${report.memo.actionablePlaybook}`;
}
