import {
  ADVERSARIAL_MINT,
  buildAdversarialRiskFixture,
  isValidSolanaMintOrFixture,
  PRESET_TOKENS,
} from '../engine/presets.ts';
import { scoreTokenRisk } from '../engine/riskScorer.ts';
import { answerCopilotQuestion, formatCleanUsd } from '../engine/copilot.ts';
import workshopJson from '../../config/workshop-takeaways.json';
import mcpJsonRaw from '../../.mcp.json';
import type {
  AiResearchMemo,
  FullTokenResearchReport,
  OhlcvPoint,
  SecurityFlag,
  Token2022ExtensionAudit,
  TokenOverviewData,
  TokenSecurityData,
  WorkshopTakeawaysConfig,
} from '../types/research.ts';

export const STATIC_WORKSHOP_CONFIG = workshopJson as WorkshopTakeawaysConfig;
export const STATIC_MCP_JSON_TEXT = JSON.stringify(mcpJsonRaw, null, 2);

const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

export const STATIC_MCP_TOOLS = [
  {
    name: 'get-defi-v3-search',
    upstream: 'Q1: Which token? · /defi/v3/search',
    description:
      'Resolve a Solana token symbol or name (e.g. JUP, BONK, ORCA) to its verified Base58 mint address.',
  },
  {
    name: 'get-defi-token_overview',
    upstream: 'Q2: Is it alive? · /defi/token_overview',
    description:
      'Fetch live price, market cap, base-pair DEX liquidity, and 24h volume.',
  },
  {
    name: 'get-defi-token_security',
    upstream: 'Q3: Is it safe? · Lite+ Unlocked Free via Solana RPC',
    description:
      'Fail-closed SPL & Token-2022 Mint/Freeze authority, permanentDelegate, transferFeeConfig, and BigInt supply audit.',
  },
  {
    name: 'get-holder-v1-distribution',
    upstream: 'Q4: Who holds it? · Lite+ Unlocked Free via 2-Hop RPC',
    description:
      '2-hop getMultipleAccounts DEX/Program PDA vault vs EOA whale supply distribution.',
  },
  {
    name: 'get-defi-v2-tokens-top_traders',
    upstream: 'Q5: Who is buying? · /defi/v2/tokens/top_traders',
    description:
      'Analyze 24h buys vs sells orderflow split, >93% buy honeypot asymmetry, and Vol/Liquidity turnover.',
  },
  {
    name: 'get-defi-v3-ohlcv',
    upstream: 'Q6: How has price moved? · /defi/v3/ohlcv',
    description:
      'Return 24h hourly price & volume trend candles (Birdeye 1H or transparent zero-key anchor curve).',
  },
  {
    name: 'solscope_full_research_report',
    upstream: 'Scoped 6-Tool Orchestrator + Deterministic 0-100 Rubric',
    description:
      'Chain all 6 Playbook tools with a 60s burst cache into a fail-closed 0-100 safety radar & execution memo.',
  },
];

function bigIntSupplyToUiBrowser(rawSupplyStr: string, decimals: number): number {
  try {
    const clean = rawSupplyStr.trim();
    if (!/^\d+$/.test(clean)) return 0;
    const raw = BigInt(clean);
    const scale = 10n ** BigInt(Math.max(0, Math.min(18, decimals)));
    const whole = raw / scale;
    const rem = raw % scale;
    const frac = rem.toString().padStart(Math.max(1, decimals), '0').slice(0, 6);
    return Number(`${whole.toString()}.${frac}`);
  } catch {
    return 0;
  }
}

function parseToken2022Browser(
  extensionsRaw: unknown
): Token2022ExtensionAudit | undefined {
  if (!Array.isArray(extensionsRaw)) return undefined;
  let hasPermanentDelegate = false;
  let permanentDelegate: string | null = null;
  let transferFeeBps: number | null = null;
  let defaultAccountStateFrozen = false;
  const extensionNames: string[] = [];

  for (const ext of extensionsRaw) {
    if (!ext || typeof ext !== 'object') continue;
    const e = ext as { extension?: string; state?: Record<string, unknown> };
    const name = String(e.extension ?? '');
    if (name) extensionNames.push(name);
    const st = e.state ?? {};
    if (name === 'permanentDelegate' && st.delegate) {
      hasPermanentDelegate = true;
      permanentDelegate = String(st.delegate);
    }
    if (name === 'transferFeeConfig') {
      const newer = st.newerTransferFee as Record<string, unknown> | undefined;
      const older = st.olderTransferFee as Record<string, unknown> | undefined;
      transferFeeBps = Number(
        newer?.transferFeeBasisPoints ?? older?.transferFeeBasisPoints ?? 0
      );
    }
    if (
      name === 'defaultAccountState' &&
      String(st.accountState ?? '').toLowerCase() === 'frozen'
    ) {
      defaultAccountStateFrozen = true;
    }
  }
  return {
    hasPermanentDelegate,
    permanentDelegate,
    transferFeeBps,
    defaultAccountStateFrozen,
    extensionNames,
  };
}

function buildBrowserOhlcv(overview: TokenOverviewData): OhlcvPoint[] {
  const now = Math.floor(Date.now() / 3600_000) * 3600_000;
  const pNow = Math.max(overview.priceUsd, 1e-10);
  const p1h = pNow / Math.max(0.2, 1 + overview.priceChange1h / 100);
  const p6h = pNow / Math.max(0.2, 1 + overview.priceChange6h / 100);
  const p24h = pNow / Math.max(0.2, 1 + overview.priceChange24h / 100);
  const avgVol = Math.max(1, overview.volume24hUsd / 24);

  return Array.from({ length: 24 }, (_, idx) => {
    const ts = now - (23 - idx) * 3600_000;
    const base =
      idx < 18
        ? p24h + (p6h - p24h) * (idx / 18)
        : idx < 22
          ? p6h + (p1h - p6h) * ((idx - 18) / 4)
          : pNow;
    const wave = idx === 23 ? 0 : Math.sin(idx * 1.5) * 0.007 * base;
    const close = Math.max(1e-10, base + wave);
    const open = idx === 0 ? p24h : Math.max(1e-10, base - wave * 0.7);
    const spread = Math.max(Math.abs(close - open) * 0.6, close * 0.008);
    return {
      timestamp: ts,
      label: new Date(ts).toISOString().slice(11, 16),
      open: Number(open.toPrecision(6)),
      high: Number((Math.max(open, close) + spread).toPrecision(6)),
      low: Number(Math.max(1e-10, Math.min(open, close) - spread).toPrecision(6)),
      close: Number(close.toPrecision(6)),
      volume: Math.round(avgVol * (0.75 + 0.5 * Math.abs(Math.sin(idx)))),
      isEstimated: true,
    };
  });
}

function buildBrowserMemo(
  overview: TokenOverviewData,
  security: TokenSecurityData,
  overallScore: number,
  verdict: FullTokenResearchReport['risk']['verdict'],
  riskLevel: FullTokenResearchReport['risk']['riskLevel']
): AiResearchMemo {
  const bullishSignals: string[] = [];
  const riskWarnings: string[] = [];

  if (
    security.authoritiesVerified &&
    security.mintAuthority === null &&
    security.freezeAuthority === null
  ) {
    bullishSignals.push('Mint and Freeze authorities verified REVOKED via Solana RPC.');
  }
  if (overview.liquidityUsd >= 250_000) {
    bullishSignals.push(
      `Deep DEX liquidity (${formatCleanUsd(overview.liquidityUsd)}) supports clean execution.`
    );
  }
  for (const f of security.securityFlags) {
    if (f.severity === 'critical' || f.severity === 'warn') {
      riskWarnings.push(`${f.label}: ${f.detail}`);
    }
  }
  if (!riskWarnings.length) {
    riskWarnings.push('No critical contract flags triggered; monitor normal DEX volatility.');
  }
  if (!bullishSignals.length) {
    bullishSignals.push('No institutional safety anchors passed; high-risk profile.');
  }

  const critReasons = security.securityFlags
    .filter((f) => f.severity === 'critical')
    .map((f) => f.label)
    .join('; ');

  return {
    headline:
      verdict === 'HIGH_RUG_DANGER'
        ? `CRITICAL ALERT: ${overview.symbol} triggers danger flags (${overallScore}/100)`
        : `${overview.symbol} scored ${overallScore}/100 (${riskLevel.replace('_', ' ')})`,
    executiveSummary: `${overview.name} (${overview.symbol}) trades at ${formatCleanUsd(
      overview.priceUsd
    )} with ${formatCleanUsd(overview.liquidityUsd)} DEX liquidity and ${formatCleanUsd(
      overview.volume24hUsd
    )} 24h volume.`,
    bullishSignals,
    riskWarnings,
    actionablePlaybook:
      verdict === 'HIGH_RUG_DANGER'
        ? `DO NOT SWAP. Critical blockers: ${critReasons || 'severe contract risk'}.`
        : !security.authoritiesVerified
          ? 'Authorities unverified in browser fallback — start local SolScope MCP server before trading.'
          : `Route via Jupiter with standard slippage guard against ${formatCleanUsd(
              overview.liquidityUsd
            )} pool liquidity.`,
    agentConfidencePct: security.authoritiesVerified ? 88 : 65,
  };
}

export async function runBrowserFallbackResearch(
  mint: string
): Promise<FullTokenResearchReport> {
  const cleanMint = mint.trim();
  if (!isValidSolanaMintOrFixture(cleanMint)) {
    throw new Error('Invalid Base58 Solana mint address.');
  }

  if (cleanMint === ADVERSARIAL_MINT) {
    const fix = buildAdversarialRiskFixture();
    const risk = scoreTokenRisk(fix.overview, fix.security);
    const memo = buildBrowserMemo(
      fix.overview,
      fix.security,
      risk.overallScore,
      risk.verdict,
      risk.riskLevel
    );
    return { ...fix, risk, memo };
  }

  const t0 = performance.now();
  const res = await fetch(
    `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(cleanMint)}`
  );
  const data = await res.json();
  const pairs = (data.pairs ?? [])
    .filter(
      (p: { chainId: string; baseToken?: { address?: string } }) =>
        p.chainId === 'solana' && p.baseToken?.address === cleanMint
    )
    .sort(
      (
        a: { liquidity?: { usd?: number } },
        b: { liquidity?: { usd?: number } }
      ) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0)
    );

  if (!pairs.length) {
    throw new Error(`No Solana base pairs found for ${cleanMint}`);
  }

  const top = pairs[0];
  const liq = pairs
    .slice(0, 8)
    .reduce(
      (s: number, p: { liquidity?: { usd?: number } }) =>
        s + (p.liquidity?.usd ?? 0),
      0
    );
  const vol = pairs
    .slice(0, 8)
    .reduce(
      (s: number, p: { volume?: { h24?: number } }) => s + (p.volume?.h24 ?? 0),
      0
    );
  const buys = pairs
    .slice(0, 8)
    .reduce(
      (s: number, p: { txns?: { h24?: { buys?: number } } }) =>
        s + (p.txns?.h24?.buys ?? 0),
      0
    );
  const sells = pairs
    .slice(0, 8)
    .reduce(
      (s: number, p: { txns?: { h24?: { sells?: number } } }) =>
        s + (p.txns?.h24?.sells ?? 0),
      0
    );

  const overview: TokenOverviewData = {
    address: cleanMint,
    symbol: top.baseToken?.symbol || 'SPL',
    name: top.baseToken?.name || 'Solana Token',
    decimals: 6,
    logoURI: top.info?.imageUrl,
    priceUsd: Number(top.priceUsd ?? 0),
    priceChange5m: top.priceChange?.m5 ?? 0,
    priceChange1h: top.priceChange?.h1 ?? 0,
    priceChange6h: top.priceChange?.h6 ?? 0,
    priceChange24h: top.priceChange?.h24 ?? 0,
    volume24hUsd: vol,
    liquidityUsd: liq,
    fdvUsd: top.fdv ?? 0,
    marketCapUsd: top.marketCap ?? top.fdv ?? 0,
    txns24hBuys: buys,
    txns24hSells: sells,
    primaryDex: top.dexId || 'raydium',
    pairAddress: top.pairAddress || '',
    pairCreatedAt: top.pairCreatedAt,
  };

  // Attempt direct CORS Solana RPC getAccountInfo — FAIL CLOSED if blocked!
  let authoritiesVerified = false;
  let mintAuthority: string | null = null;
  let freezeAuthority: string | null = null;
  let isToken2022 = false;
  let token2022Extensions: Token2022ExtensionAudit | undefined;
  let supplyRaw = '0';
  let supplyUi = 0;
  let decimals = 6;

  try {
    const rpcRes = await fetch('https://solana-rpc.publicnode.com', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getAccountInfo',
        params: [cleanMint, { encoding: 'jsonParsed' }],
      }),
    });
    const rpcJson = await rpcRes.json();
    const val = rpcJson?.result?.value;
    const info = val?.data?.parsed?.info;
    if (info) {
      authoritiesVerified = true;
      isToken2022 = val.owner === TOKEN_2022_PROGRAM;
      decimals = info.decimals ?? 6;
      overview.decimals = decimals;
      mintAuthority = info.mintAuthority ?? null;
      freezeAuthority = info.freezeAuthority ?? null;
      supplyRaw = String(info.supply ?? '0');
      supplyUi = bigIntSupplyToUiBrowser(supplyRaw, decimals);
      if (isToken2022) {
        token2022Extensions = parseToken2022Browser(info.extensions);
      }
    }
  } catch {
    authoritiesVerified = false;
  }

  const flags: SecurityFlag[] = [];
  if (!authoritiesVerified) {
    flags.push({
      code: 'BROWSER_AUTHORITY_UNVERIFIED',
      severity: 'warn',
      label: 'SPL Authorities Unverified (Fail-Closed Browser Mode)',
      detail: 'Start local SolScope MCP server to verify on-chain Mint/Freeze authorities.',
    });
  } else {
    flags.push({
      code: mintAuthority === null ? 'MINT_REVOKED' : 'MINT_ACTIVE',
      severity: mintAuthority === null ? 'pass' : 'critical',
      label: mintAuthority === null ? 'Mint Authority Revoked' : 'Mint Authority ACTIVE',
      detail:
        mintAuthority === null
          ? 'Fixed supply verified directly via Solana RPC.'
          : 'Active mint authority can inflate token supply.',
    });
    flags.push({
      code: freezeAuthority === null ? 'FREEZE_REVOKED' : 'FREEZE_ACTIVE',
      severity: freezeAuthority === null ? 'pass' : 'critical',
      label:
        freezeAuthority === null
          ? 'Freeze Authority Revoked'
          : 'Freeze Authority ACTIVE',
      detail:
        freezeAuthority === null
          ? 'Holder accounts cannot be frozen.'
          : 'Active freeze authority can lock buyer accounts.',
    });
  }

  flags.push({
    code: 'LIQUIDITY_CHECK',
    severity: liq >= 50_000 ? 'pass' : 'warn',
    label: `Base-Matched DEX Liquidity ${formatCleanUsd(liq)}`,
    detail: `Aggregated ${Math.min(pairs.length, 8)} Solana pools.`,
  });

  const security: TokenSecurityData = {
    authoritiesVerified,
    holderScanStatus: 'unavailable',
    mintAuthority,
    freezeAuthority,
    isToken2022,
    token2022Extensions,
    supplyRaw,
    supplyUi,
    decimals,
    mutableMetadata: null,
    top10HolderPct: 0,
    top10NonVaultPct: 0,
    top1HolderPct: 0,
    topHolders: [],
    securityFlags: flags,
  };

  const risk = scoreTokenRisk(overview, security);
  const memo = buildBrowserMemo(
    overview,
    security,
    risk.overallScore,
    risk.verdict,
    risk.riskLevel
  );

  return {
    generatedAt: new Date().toISOString(),
    engineMode: 'solana-rpc+dexscreener',
    ohlcvMode: 'estimated-anchor-curve',
    overview,
    security,
    ohlcv: buildBrowserOhlcv(overview),
    risk,
    memo,
    mcpTraces: [
      {
        id: 'browser-trace-1',
        toolName: 'get-defi-token_overview',
        playbookQuestion: 'Is it alive?',
        birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/token_overview',
        providerUsed: 'solana-rpc+dexscreener',
        cached: false,
        durationMs: Math.round(performance.now() - t0),
        requestArgs: { address: cleanMint, chain: 'solana' },
        responsePreview: {
          symbol: overview.symbol,
          priceUsd: overview.priceUsd,
          liquidityUsd: Math.round(liq),
        },
      },
    ],
  };
}

export { PRESET_TOKENS, answerCopilotQuestion, formatCleanUsd };
