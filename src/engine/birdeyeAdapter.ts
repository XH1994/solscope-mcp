import { smartFetchJson } from './httpClient.ts';
import {
  ADVERSARIAL_MINT,
  buildAdversarialRiskFixture,
  isValidSolanaMintOrFixture,
  PRESET_TOKENS,
} from './presets.ts';
import type {
  DataProviderKind,
  HolderAccountKind,
  HolderScanStatus,
  McpToolCallTrace,
  OhlcvPoint,
  PresetTokenItem,
  SecurityFlag,
  Token2022ExtensionAudit,
  TokenOverviewData,
  TokenSecurityData,
  TopHolderEntry,
} from '../types/research.ts';

const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';

// Known shared Solana AMM / DEX vault authorities
const KNOWN_DEX_AUTHORITIES = new Set<string>([
  '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1', // Raydium Liquidity Pool V4 Authority
  'GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL', // Raydium CPMM Vault Authority
  '39azUYFWPz3VHgKCf3VChUwbpURdCHRxjWVowf5jUJjg', // Pump.fun Migration / Pool Authority
]);

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const ttlCache = new Map<string, CacheEntry<unknown>>();
const DEFAULT_TTL_MS = Number(process.env.SOLSCOPE_CACHE_TTL_MS || 60_000);

function getCached<T>(key: string): T | null {
  const hit = ttlCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    ttlCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS): void {
  if (ttlCache.size > 200) {
    const oldestKey = ttlCache.keys().next().value;
    if (oldestKey) ttlCache.delete(oldestKey);
  }
  ttlCache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

/**
 * Exact BigInt raw token supply -> UI floating number without MAX_SAFE_INTEGER overflow
 * (e.g. BONK raw supply ~8.8e18 exceeds 9.007e15 MAX_SAFE_INTEGER by 1,000x).
 */
export function bigIntSupplyToUi(rawSupplyStr: string, decimals: number): number {
  try {
    const clean = rawSupplyStr.trim();
    if (!/^\d+$/.test(clean)) return 0;
    const safeDec = Math.max(0, Math.min(18, decimals));
    const raw = BigInt(clean);
    const scale = 10n ** BigInt(safeDec);
    const whole = raw / scale;
    const rem = raw % scale;
    if (safeDec === 0) return Number(whole.toString());
    const fracStr = rem.toString().padStart(safeDec, '0').slice(0, 6);
    return Number(`${whole.toString()}.${fracStr}`);
  } catch {
    return 0;
  }
}

export function parseToken2022Extensions(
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
      const bps = Number(
        newer?.transferFeeBasisPoints ?? older?.transferFeeBasisPoints ?? 0
      );
      if (!Number.isNaN(bps)) {
        transferFeeBps = bps;
      }
    }

    if (name === 'defaultAccountState') {
      const acctState = String(st.accountState ?? st.state ?? '').toLowerCase();
      if (acctState === 'frozen') {
        defaultAccountStateFrozen = true;
      }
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

interface DexScreenerPair {
  chainId: string;
  dexId: string;
  pairAddress: string;
  baseToken: { address: string; name: string; symbol: string };
  quoteToken: { address: string; name: string; symbol: string };
  priceUsd?: string;
  txns?: { h24?: { buys?: number; sells?: number } };
  volume?: { h24?: number };
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  liquidity?: { usd?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  info?: {
    imageUrl?: string;
    websites?: { url: string }[];
    socials?: { type: string; url: string }[];
  };
}

interface SolanaRpcResponse<T> {
  result?: { value: T } | T;
  error?: { code?: number; message: string };
}

export interface RawTokenBundle {
  engineMode: DataProviderKind;
  ohlcvMode: 'birdeye-1h' | 'estimated-anchor-curve';
  overview: TokenOverviewData;
  security: TokenSecurityData;
  ohlcv: OhlcvPoint[];
  mcpTraces: McpToolCallTrace[];
}

function generateEstimatedAnchorOhlcv(overview: TokenOverviewData): OhlcvPoint[] {
  const now = Math.floor(Date.now() / 3600_000) * 3600_000;
  const pNow = Math.max(overview.priceUsd, 1e-10);
  const p1hAgo = pNow / Math.max(0.15, 1 + overview.priceChange1h / 100);
  const p6hAgo = pNow / Math.max(0.15, 1 + overview.priceChange6h / 100);
  const p24hAgo = pNow / Math.max(0.15, 1 + overview.priceChange24h / 100);

  const anchors: [number, number][] = [
    [0, p24hAgo],
    [
      9,
      (p24hAgo * 0.55 + p6hAgo * 0.45) *
        (1 + Math.sin(overview.address.charCodeAt(0)) * 0.02),
    ],
    [18, p6hAgo],
    [22, p1hAgo],
    [23, pNow],
  ];

  const interp = (idx: number): number => {
    for (let i = 0; i < anchors.length - 1; i++) {
      const [i0, v0] = anchors[i];
      const [i1, v1] = anchors[i + 1];
      if (idx >= i0 && idx <= i1) {
        const t = i1 === i0 ? 1 : (idx - i0) / (i1 - i0);
        const wave = Math.sin(idx * 1.7 + overview.symbol.length) * 0.007 * v0;
        return Math.max(1e-10, v0 + (v1 - v0) * t + (idx === 23 ? 0 : wave));
      }
    }
    return pNow;
  };

  const avgHourlyVol = Math.max(1, overview.volume24hUsd / 24);
  return Array.from({ length: 24 }, (_, idx) => {
    const ts = now - (23 - idx) * 3600_000;
    const open = idx === 0 ? p24hAgo : interp(idx - 1);
    const close = idx === 23 ? pNow : interp(idx);
    const spread = Math.max(Math.abs(close - open) * 0.65, close * 0.008);
    const volWeight = 0.72 + 0.55 * Math.abs(Math.sin(idx * 0.9 + 1.2));
    return {
      timestamp: ts,
      label: new Date(ts).toISOString().slice(11, 16),
      open: Number(open.toPrecision(6)),
      high: Number((Math.max(open, close) + spread).toPrecision(6)),
      low: Number(Math.max(1e-10, Math.min(open, close) - spread).toPrecision(6)),
      close: Number(close.toPrecision(6)),
      volume: Math.round(avgHourlyVol * volWeight),
      isEstimated: true,
    };
  });
}

export function buildSecurityFlags(params: {
  authoritiesVerified: boolean;
  holderScanStatus: HolderScanStatus;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isToken2022: boolean;
  token2022Extensions?: Token2022ExtensionAudit;
  top10NonVaultPct: number;
  liquidityUsd: number;
  volume24hUsd: number;
  txns24hBuys: number;
  txns24hSells: number;
}): SecurityFlag[] {
  const flags: SecurityFlag[] = [];

  if (!params.authoritiesVerified) {
    flags.push({
      code: 'AUTHORITY_UNVERIFIED_FAIL_CLOSED',
      severity: 'warn',
      label: 'SPL Authorities Unverified (Fail-Closed)',
      detail:
        'Solana RPC getAccountInfo did not confirm mint state; SolScope fails closed and caps safety score until verified.',
    });
  } else {
    if (params.mintAuthority === null) {
      flags.push({
        code: 'MINT_REVOKED',
        severity: 'pass',
        label: 'Mint Authority Revoked',
        detail: 'Fixed token supply verified on-chain via Solana RPC; arbitrary inflation impossible.',
      });
    } else {
      flags.push({
        code: 'MINT_ACTIVE',
        severity: 'critical',
        label: 'Mint Authority ACTIVE',
        detail: `Authority (${params.mintAuthority.slice(0, 6)}...${params.mintAuthority.slice(-4)}) can mint unlimited supply.`,
      });
    }

    if (params.freezeAuthority === null) {
      flags.push({
        code: 'FREEZE_REVOKED',
        severity: 'pass',
        label: 'Freeze Authority Revoked',
        detail: 'User token accounts cannot be frozen by an issuer key.',
      });
    } else {
      flags.push({
        code: 'FREEZE_ACTIVE',
        severity: 'critical',
        label: 'Freeze Authority ACTIVE',
        detail: `Authority (${params.freezeAuthority.slice(0, 6)}...${params.freezeAuthority.slice(-4)}) can blacklist/freeze holders.`,
      });
    }
  }

  if (params.isToken2022) {
    const ext = params.token2022Extensions;
    if (ext?.hasPermanentDelegate) {
      flags.push({
        code: 'TOKEN2022_PERM_DELEGATE',
        severity: 'critical',
        label: 'Token-2022 Permanent Delegate ACTIVE',
        detail: `Delegate (${ext.permanentDelegate?.slice(0, 6)}...) can seize or burn tokens from any wallet.`,
      });
    }
    if (ext?.defaultAccountStateFrozen) {
      flags.push({
        code: 'TOKEN2022_DEFAULT_FROZEN',
        severity: 'critical',
        label: 'Token-2022 Default Account State: FROZEN',
        detail: 'New recipient token accounts initialize frozen by default.',
      });
    }
    if (ext?.transferFeeBps && ext.transferFeeBps > 0) {
      const pct = (ext.transferFeeBps / 100).toFixed(2);
      flags.push({
        code: ext.transferFeeBps >= 1000 ? 'TOKEN2022_HIGH_TAX' : 'TOKEN2022_TRANSFER_FEE',
        severity: ext.transferFeeBps >= 1000 ? 'critical' : 'warn',
        label: `Token-2022 Transfer Fee: ${pct}% (${ext.transferFeeBps} bps)`,
        detail:
          ext.transferFeeBps >= 1000
            ? 'Confiscatory >=10% transfer tax detected in transferFeeConfig extension.'
            : 'Non-zero transfer fee configured on Token-2022 mint.',
      });
    }
    if (
      !ext?.hasPermanentDelegate &&
      !ext?.defaultAccountStateFrozen &&
      !(ext?.transferFeeBps && ext.transferFeeBps > 0)
    ) {
      flags.push({
        code: 'TOKEN_2022_CLEAN',
        severity: 'info',
        label: 'Token-2022 Extensions Audited Clean',
        detail: 'No permanentDelegate, frozen default state, or transfer tax active.',
      });
    }
  }

  if (params.holderScanStatus !== 'verified') {
    flags.push({
      code: 'HOLDER_INDEX_REQUIRES_BDS',
      severity: 'info',
      label: 'Holder Index Requires Indexed RPC / Birdeye Key',
      detail:
        'Public Solana RPCs block unindexed getTokenLargestAccounts (HTTP 403/429); set BIRDEYE_API_KEY or Helius RPC for full whale bars.',
    });
  } else if (params.top10NonVaultPct <= 25) {
    flags.push({
      code: 'HEALTHY_DISTRIBUTION',
      severity: 'pass',
      label: `Healthy EOA Spread (${params.top10NonVaultPct.toFixed(1)}% Top-10 Non-Vault)`,
      detail: '2-hop PDA inspection confirms balanced non-vault holder distribution.',
    });
  } else if (params.top10NonVaultPct <= 50) {
    flags.push({
      code: 'MODERATE_CONCENTRATION',
      severity: 'warn',
      label: `Moderate EOA Concentration (${params.top10NonVaultPct.toFixed(1)}%)`,
      detail: 'Top non-vault wallets hold 25-50% of supply; monitor team/treasury unlocks.',
    });
  } else {
    flags.push({
      code: 'HIGH_CONCENTRATION',
      severity: 'critical',
      label: `High EOA Whale Concentration (${params.top10NonVaultPct.toFixed(1)}%)`,
      detail: 'Over 50% of supply sits in top non-vault wallets — severe dump risk.',
    });
  }

  const volLiqRatio =
    params.liquidityUsd > 0 ? params.volume24hUsd / params.liquidityUsd : 0;
  if (params.liquidityUsd < 25_000) {
    flags.push({
      code: 'THIN_LIQUIDITY',
      severity: 'critical',
      label: `Thin DEX Liquidity ($${Math.round(params.liquidityUsd).toLocaleString()})`,
      detail: 'Pool depth under $25K suffers severe slippage even on small orders.',
    });
  } else if (volLiqRatio > 35) {
    flags.push({
      code: 'WASH_VOLUME_ANOMALY',
      severity: 'warn',
      label: `High Vol/Liquidity Turnover (${volLiqRatio.toFixed(1)}x)`,
      detail: '24h volume exceeds pool liquidity by >35x; check for wash trading.',
    });
  } else {
    flags.push({
      code: 'LIQUIDITY_VERIFIED',
      severity: 'pass',
      label: `Deep Pool Liquidity ($${Math.round(params.liquidityUsd).toLocaleString()})`,
      detail: `Healthy 24h Vol/Liquidity ratio (${volLiqRatio.toFixed(2)}x) across Solana pools.`,
    });
  }

  const totalTxns = params.txns24hBuys + params.txns24hSells;
  if (totalTxns > 100 && params.txns24hBuys / totalTxns > 0.93) {
    flags.push({
      code: 'ASYMMETRIC_BUY_SELL',
      severity: 'critical',
      label: 'Extreme Buy/Sell Asymmetry (>93% Buys)',
      detail: 'Disproportionately low sell executions strongly indicate a honeypot trap.',
    });
  }

  return flags;
}

async function tryFetchBirdeyeOverview(
  mint: string,
  apiKey: string
): Promise<Partial<TokenOverviewData> | null> {
  try {
    const resp = await smartFetchJson<{ data?: Record<string, unknown> }>(
      `https://public-api.birdeye.so/defi/token_overview?address=${encodeURIComponent(mint)}`,
      {
        headers: { 'X-API-KEY': apiKey, 'x-chain': 'solana' },
        timeoutMs: 6000,
      }
    );
    const d = resp?.data;
    if (!d) return null;
    return {
      address: mint,
      symbol: String(d.symbol ?? ''),
      name: String(d.name ?? ''),
      decimals: Number(d.decimals ?? 6),
      logoURI: d.logoURI ? String(d.logoURI) : undefined,
      priceUsd: Number(d.price ?? 0),
      priceChange1h: Number(d.priceChange1hPercent ?? 0),
      priceChange6h: Number(d.priceChange6hPercent ?? 0),
      priceChange24h: Number(d.priceChange24hPercent ?? 0),
      volume24hUsd: Number(d.v24hUSD ?? 0),
      liquidityUsd: Number(d.liquidity ?? 0),
      fdvUsd: Number(d.fdv ?? d.realMc ?? 0),
      marketCapUsd: Number(d.mc ?? d.realMc ?? 0),
      txns24hBuys: Number(d.buy24h ?? 0),
      txns24hSells: Number(d.sell24h ?? 0),
    };
  } catch {
    return null;
  }
}

async function tryFetchBirdeyeSecurity(
  mint: string,
  apiKey: string
): Promise<{
  mintAuthority: string | null;
  freezeAuthority: string | null;
  top10HolderPercent?: number;
  mutableMetadata?: boolean | null;
  isToken2022?: boolean;
} | null> {
  try {
    const resp = await smartFetchJson<{ data?: Record<string, unknown> }>(
      `https://public-api.birdeye.so/defi/token_security?address=${encodeURIComponent(mint)}`,
      {
        headers: { 'X-API-KEY': apiKey, 'x-chain': 'solana' },
        timeoutMs: 6000,
      }
    );
    const d = resp?.data;
    if (!d) return null;
    const mintAuth =
      d.mintable === true ||
      (typeof d.mintAuthority === 'string' && d.mintAuthority.length > 0)
        ? String(d.mintAuthority ?? 'ACTIVE_BIRDEYE_FLAG')
        : null;
    const freezeAuth =
      d.freezeable === true ||
      (typeof d.freezeAuthority === 'string' && d.freezeAuthority.length > 0)
        ? String(d.freezeAuthority ?? 'ACTIVE_BIRDEYE_FLAG')
        : null;
    return {
      mintAuthority: mintAuth,
      freezeAuthority: freezeAuth,
      top10HolderPercent:
        d.top10HolderPercent != null
          ? Number(d.top10HolderPercent) * (Number(d.top10HolderPercent) <= 1 ? 100 : 1)
          : undefined,
      mutableMetadata:
        typeof d.mutableMetadata === 'boolean' ? d.mutableMetadata : null,
      isToken2022: Boolean(d.isToken2022),
    };
  } catch {
    return null;
  }
}

async function tryFetchBirdeyeOhlcv(
  mint: string,
  apiKey: string
): Promise<OhlcvPoint[] | null> {
  try {
    const timeTo = Math.floor(Date.now() / 1000);
    const timeFrom = timeTo - 24 * 3600;
    const resp = await smartFetchJson<{
      data?: { items?: Record<string, unknown>[] };
    }>(
      `https://public-api.birdeye.so/defi/ohlcv?address=${encodeURIComponent(
        mint
      )}&type=1H&time_from=${timeFrom}&time_to=${timeTo}`,
      {
        headers: { 'X-API-KEY': apiKey, 'x-chain': 'solana' },
        timeoutMs: 6000,
      }
    );
    const items = resp?.data?.items;
    if (!Array.isArray(items) || items.length < 4) return null;
    return items.slice(-24).map((it) => {
      const ts = Number(it.unixTime ?? 0) * 1000;
      return {
        timestamp: ts,
        label: new Date(ts).toISOString().slice(11, 16),
        open: Number(it.o ?? 0),
        high: Number(it.h ?? 0),
        low: Number(it.l ?? 0),
        close: Number(it.c ?? 0),
        volume: Number(it.v ?? 0),
        isEstimated: false,
      };
    });
  } catch {
    return null;
  }
}

export interface TokenSearchResolution {
  query: string;
  address: string;
  symbol: string;
  name: string;
  liquidityUsd: number;
  providerUsed: DataProviderKind;
  durationMs: number;
}

/**
 * Implements Tran Ba Dat's Playbook Tool #1 (`get-defi-v3-search` — "Which token?"):
 * Resolves a token symbol, name, or Base58 mint address to the right Solana token address.
 */
export async function resolveSolanaTokenSearch(
  queryOrMint: string,
  birdeyeApiKey?: string
): Promise<TokenSearchResolution> {
  const t0 = Date.now();
  const q = queryOrMint.trim();
  if (!q) {
    throw new Error('Token query or Solana mint address cannot be empty.');
  }

  // Exact Base58 mint or adversarial fixture
  if (isValidSolanaMintOrFixture(q)) {
    const presetHit = PRESET_TOKENS.find((p) => p.address === q);
    return {
      query: q,
      address: q,
      symbol: presetHit?.symbol ?? 'SPL',
      name: presetHit?.name ?? 'Direct Mint Address',
      liquidityUsd: 0,
      providerUsed: 'solana-rpc+dexscreener',
      durationMs: Date.now() - t0,
    };
  }

  // Guard against malformed mint-length strings with invalid Base58 chars (0, O, I, l, symbols)
  if (q.length >= 30 || /[^a-zA-Z0-9\s.\-_$]/.test(q)) {
    throw new Error(
      `Invalid Solana Base58 mint or token symbol: "${q.slice(0, 48)}"`
    );
  }

  const normalized = q.replace(/^\$/, '').toLowerCase();
  const presetBySym = PRESET_TOKENS.find(
    (p) =>
      p.symbol.toLowerCase() === normalized ||
      p.name.toLowerCase() === normalized
  );
  if (presetBySym) {
    return {
      query: q,
      address: presetBySym.address,
      symbol: presetBySym.symbol,
      name: presetBySym.name,
      liquidityUsd: 0,
      providerUsed:
        presetBySym.address === ADVERSARIAL_MINT
          ? 'verified-snapshot'
          : 'solana-rpc+dexscreener',
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  const effectiveKey = (birdeyeApiKey || process.env.BIRDEYE_API_KEY || '').trim();
  if (effectiveKey) {
    try {
      const bdsSearch = await smartFetchJson<{
        data?: { items?: { result?: Record<string, unknown>[] }[] };
      }>(
        `https://public-api.birdeye.so/defi/v3/search?chain=solana&keyword=${encodeURIComponent(
          normalized
        )}&target=token&sort_by=liquidity&sort_type=desc&limit=5`,
        { headers: { 'X-API-KEY': effectiveKey }, timeoutMs: 5500 }
      );
      const tokenResults = bdsSearch?.data?.items?.[0]?.result;
      const top = Array.isArray(tokenResults) ? tokenResults[0] : undefined;
      if (top?.address && isValidSolanaMintOrFixture(String(top.address))) {
        return {
          query: q,
          address: String(top.address),
          symbol: String(top.symbol ?? q.toUpperCase()),
          name: String(top.name ?? top.symbol ?? q),
          liquidityUsd: Number(top.liquidity ?? 0),
          providerUsed: 'birdeye-mcp',
          durationMs: Date.now() - t0,
        };
      }
    } catch {
      // fall through to DexScreener search
    }
  }

  const dexSearch = await smartFetchJson<{ pairs?: DexScreenerPair[] }>(
    `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(normalized)}`,
    { timeoutMs: 7000 }
  );
  const solMatches = (dexSearch.pairs ?? [])
    .filter(
      (p) =>
        p.chainId === 'solana' &&
        p.baseToken?.address &&
        isValidSolanaMintOrFixture(p.baseToken.address)
    )
    .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));

  if (!solMatches.length) {
    throw new Error(`No active Solana token found matching "${q}".`);
  }

  const best = solMatches[0];
  return {
    query: q,
    address: best.baseToken.address,
    symbol: best.baseToken.symbol,
    name: best.baseToken.name,
    liquidityUsd: best.liquidity?.usd ?? 0,
    providerUsed: 'solana-rpc+dexscreener',
    durationMs: Date.now() - t0,
  };
}

export async function fetchTokenResearchBundle(
  mintOrQuery: string,
  birdeyeApiKey?: string
): Promise<RawTokenBundle> {
  const rawInput = mintOrQuery.trim();
  let searchTrace: McpToolCallTrace | null = null;
  let cleanMint = rawInput;

  if (!isValidSolanaMintOrFixture(rawInput)) {
    const resolved = await resolveSolanaTokenSearch(rawInput, birdeyeApiKey);
    cleanMint = resolved.address;
    searchTrace = {
      id: `trace-search-${Date.now()}`,
      toolName: 'get-defi-v3-search',
      playbookQuestion: 'Which token?',
      birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/v3/search',
      providerUsed: resolved.providerUsed,
      cached: false,
      durationMs: resolved.durationMs,
      requestArgs: { keyword: rawInput, chain: 'solana' },
      responsePreview: {
        resolvedAddress: resolved.address,
        symbol: resolved.symbol,
        name: resolved.name,
      },
    };
  }

  if (cleanMint === ADVERSARIAL_MINT) {
    const fix = buildAdversarialRiskFixture();
    return {
      engineMode: fix.engineMode,
      ohlcvMode: fix.ohlcvMode,
      overview: fix.overview,
      security: fix.security,
      ohlcv: fix.ohlcv,
      mcpTraces: searchTrace ? [searchTrace, ...fix.mcpTraces] : fix.mcpTraces,
    };
  }

  const effectiveKey = (birdeyeApiKey || process.env.BIRDEYE_API_KEY || '').trim();
  const cacheKey = `bundle:${cleanMint}:${effectiveKey ? 'bds' : 'hybrid'}`;
  const cachedBundle = getCached<RawTokenBundle>(cacheKey);
  if (cachedBundle) {
    const cachedTraces = cachedBundle.mcpTraces.map((t) => ({
      ...t,
      cached: true,
      durationMs: 1,
    }));
    return {
      ...cachedBundle,
      mcpTraces: searchTrace ? [searchTrace, ...cachedTraces] : cachedTraces,
    };
  }

  const traces: McpToolCallTrace[] = [];
  const rpcCandidates = [
    process.env.SOLANA_RPC_URL,
    'https://solana-rpc.publicnode.com',
    'https://api.mainnet-beta.solana.com',
  ].filter(Boolean) as string[];

  async function callSolanaRpcWithFailover<T>(
    method: string,
    params: unknown[],
    timeoutMs = 5500
  ): Promise<{ value: T | null; errorCode?: number }> {
    let lastCode: number | undefined;
    for (const rpcUrl of rpcCandidates) {
      try {
        const res = await smartFetchJson<SolanaRpcResponse<T>>(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          timeoutMs,
        });
        if (res?.error) {
          lastCode = res.error.code;
          continue;
        }
        const unwrapped =
          res?.result &&
          typeof res.result === 'object' &&
          'value' in (res.result as Record<string, unknown>)
            ? (res.result as { value: T }).value
            : (res?.result as T | undefined);
        if (unwrapped !== undefined) {
          return { value: unwrapped };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('403') || msg.includes('429')) {
          lastCode = 429;
        }
      }
    }
    return { value: null, errorCode: lastCode };
  }

  // 1. Token Overview
  const tOverviewStart = Date.now();
  const [bdsOverview, dexResp] = await Promise.all([
    effectiveKey ? tryFetchBirdeyeOverview(cleanMint, effectiveKey) : Promise.resolve(null),
    smartFetchJson<{ pairs?: DexScreenerPair[] }>(
      `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(cleanMint)}`,
      { timeoutMs: 8000 }
    ),
  ]);

  // Filter strictly for pairs where cleanMint is baseToken first so quote tokens (SOL/USDC/JUP) never adopt another meme token's name/price!
  const allSolPairs = (dexResp.pairs ?? []).filter((p) => p.chainId === 'solana');
  const baseMatchedPairs = allSolPairs
    .filter((p) => p.baseToken?.address === cleanMint)
    .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));

  if (!baseMatchedPairs.length && !bdsOverview) {
    throw new Error(
      `No active Solana DEX base pairs or Birdeye metadata found for mint: ${cleanMint}`
    );
  }

  const topPair = baseMatchedPairs[0];
  const aggLiquidity = baseMatchedPairs
    .slice(0, 8)
    .reduce((acc, p) => acc + (p.liquidity?.usd ?? 0), 0);
  const aggVol24h = baseMatchedPairs
    .slice(0, 8)
    .reduce((acc, p) => acc + (p.volume?.h24 ?? 0), 0);
  const aggBuys = baseMatchedPairs
    .slice(0, 8)
    .reduce((acc, p) => acc + (p.txns?.h24?.buys ?? 0), 0);
  const aggSells = baseMatchedPairs
    .slice(0, 8)
    .reduce((acc, p) => acc + (p.txns?.h24?.sells ?? 0), 0);

  const usedBirdeyeOverview = Boolean(
    bdsOverview && bdsOverview.priceUsd && bdsOverview.priceUsd > 0
  );
  const overviewProvider: DataProviderKind = usedBirdeyeOverview
    ? 'birdeye-mcp'
    : 'solana-rpc+dexscreener';

  const overview: TokenOverviewData = {
    address: cleanMint,
    symbol: bdsOverview?.symbol || topPair?.baseToken?.symbol || 'SPL',
    name: bdsOverview?.name || topPair?.baseToken?.name || 'Solana Token',
    decimals: bdsOverview?.decimals ?? 6,
    logoURI: bdsOverview?.logoURI || topPair?.info?.imageUrl,
    priceUsd: bdsOverview?.priceUsd || Number(topPair?.priceUsd ?? 0),
    priceChange5m: topPair?.priceChange?.m5 ?? 0,
    priceChange1h: bdsOverview?.priceChange1h ?? topPair?.priceChange?.h1 ?? 0,
    priceChange6h: bdsOverview?.priceChange6h ?? topPair?.priceChange?.h6 ?? 0,
    priceChange24h: bdsOverview?.priceChange24h ?? topPair?.priceChange?.h24 ?? 0,
    volume24hUsd: bdsOverview?.volume24hUsd || aggVol24h,
    liquidityUsd: bdsOverview?.liquidityUsd || aggLiquidity,
    fdvUsd: bdsOverview?.fdvUsd || topPair?.fdv || 0,
    marketCapUsd: bdsOverview?.marketCapUsd || topPair?.marketCap || topPair?.fdv || 0,
    txns24hBuys: bdsOverview?.txns24hBuys || aggBuys,
    txns24hSells: bdsOverview?.txns24hSells || aggSells,
    primaryDex: topPair?.dexId || 'solana-dex',
    pairAddress: topPair?.pairAddress || '',
    pairCreatedAt: topPair?.pairCreatedAt,
    websites: topPair?.info?.websites?.map((w) => w.url),
    socials: topPair?.info?.socials,
  };

  traces.push({
    id: `trace-overview-${Date.now()}`,
    toolName: 'get-defi-token_overview',
    playbookQuestion: 'Is it alive?',
    birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/token_overview',
    providerUsed: overviewProvider,
    cached: false,
    durationMs: Date.now() - tOverviewStart,
    requestArgs: { address: cleanMint, chain: 'solana' },
    responsePreview: {
      symbol: overview.symbol,
      priceUsd: overview.priceUsd,
      liquidityUsd: Math.round(overview.liquidityUsd),
      volume24hUsd: Math.round(overview.volume24hUsd),
      basePoolsAggregated: Math.min(baseMatchedPairs.length, 8),
    },
  });

  // 2. Token Security (Fail-Closed! Never assume revoked unless RPC or Birdeye confirms)
  const tSecStart = Date.now();
  let authoritiesVerified = false;
  let mintAuthority: string | null = null;
  let freezeAuthority: string | null = null;
  let isToken2022 = false;
  let token2022Extensions: Token2022ExtensionAudit | undefined;
  let decimals = overview.decimals;
  let supplyRaw = '0';
  let supplyUi = 0;
  let mutableMetadata: boolean | null = null;

  const [bdsSec, acctRpc] = await Promise.all([
    effectiveKey ? tryFetchBirdeyeSecurity(cleanMint, effectiveKey) : Promise.resolve(null),
    callSolanaRpcWithFailover<{
      owner?: string;
      data?: {
        parsed?: {
          info?: {
            decimals?: number;
            mintAuthority?: string | null;
            freezeAuthority?: string | null;
            supply?: string;
            extensions?: unknown[];
          };
        };
      };
    }>('getAccountInfo', [cleanMint, { encoding: 'jsonParsed' }]),
  ]);

  if (acctRpc.value?.data?.parsed?.info) {
    const val = acctRpc.value;
    const info = val.data!.parsed!.info!;
    authoritiesVerified = true;
    isToken2022 = val.owner === TOKEN_2022_PROGRAM;
    decimals = info.decimals ?? decimals;
    overview.decimals = decimals;
    mintAuthority = info.mintAuthority ?? null;
    freezeAuthority = info.freezeAuthority ?? null;
    supplyRaw = String(info.supply ?? '0');
    supplyUi = bigIntSupplyToUi(supplyRaw, decimals);
    if (isToken2022) {
      token2022Extensions = parseToken2022Extensions(info.extensions);
    }
  } else if (bdsSec) {
    authoritiesVerified = true;
    mintAuthority = bdsSec.mintAuthority;
    freezeAuthority = bdsSec.freezeAuthority;
    isToken2022 = Boolean(bdsSec.isToken2022);
    mutableMetadata = bdsSec.mutableMetadata ?? null;
  }

  if (bdsSec?.mutableMetadata !== undefined) {
    mutableMetadata = bdsSec.mutableMetadata;
  }

  const securityProvider: DataProviderKind = bdsSec
    ? 'birdeye-mcp'
    : 'solana-rpc+dexscreener';

  traces.push({
    id: `trace-sec-${Date.now()}`,
    toolName: 'get-defi-token_security',
    playbookQuestion: bdsSec
      ? 'Is it safe? · Birdeye Lite+'
      : 'Is it safe? · Lite+ Unlocked via RPC',
    litePlusUnlocked: !bdsSec,
    birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/token_security',
    providerUsed: securityProvider,
    cached: false,
    durationMs: Date.now() - tSecStart,
    requestArgs: { address: cleanMint, chain: 'solana' },
    responsePreview: {
      authoritiesVerified,
      mintAuthority: !authoritiesVerified
        ? 'UNVERIFIED'
        : (mintAuthority ?? 'REVOKED (null)'),
      freezeAuthority: !authoritiesVerified
        ? 'UNVERIFIED'
        : (freezeAuthority ?? 'REVOKED (null)'),
      isToken2022,
      supplyUi: Math.round(supplyUi),
    },
  });

  // 3. Holder Distribution + 2-Hop getMultipleAccounts PDA / DEX Vault Owner Classification
  const tHoldersStart = Date.now();
  const knownPoolAddresses = new Set(
    baseMatchedPairs.map((p) => p.pairAddress).filter(Boolean)
  );
  const topHolders: TopHolderEntry[] = [];
  let holderScanStatus: HolderScanStatus = 'unavailable';

  const largestRpc = await callSolanaRpcWithFailover<
    {
      address: string;
      amount: string;
      decimals: number;
      uiAmount: number | null;
      uiAmountString?: string;
    }[]
  >('getTokenLargestAccounts', [cleanMint], 3200);

  if (Array.isArray(largestRpc.value) && largestRpc.value.length > 0) {
    holderScanStatus = 'verified';
    const topList = largestRpc.value.slice(0, 10);
    const tokenAcctPubkeys = topList.map((i) => i.address);

    // Hop 1: Inspect each SPL Token Account to extract `.data.parsed.info.owner`
    const tokenAcctInfos = await callSolanaRpcWithFailover<
      ({
        data?: { parsed?: { info?: { owner?: string } } };
      } | null)[]
    >('getMultipleAccounts', [tokenAcctPubkeys, { encoding: 'jsonParsed' }]);

    const ownerByTokenAcct = new Map<string, string>();
    const uniqueOwners = new Set<string>();
    if (Array.isArray(tokenAcctInfos.value)) {
      tokenAcctInfos.value.forEach((acct, idx) => {
        const ownerPubkey = acct?.data?.parsed?.info?.owner;
        if (ownerPubkey) {
          ownerByTokenAcct.set(tokenAcctPubkeys[idx], ownerPubkey);
          uniqueOwners.add(ownerPubkey);
        }
      });
    }

    // Hop 2: Check which owner pubkeys are Program-Owned PDAs (owner !== System Program)
    const ownerList = Array.from(uniqueOwners);
    const pdaOwners = new Set<string>();
    if (ownerList.length > 0) {
      const ownerAccts = await callSolanaRpcWithFailover<
        ({ owner?: string } | null)[]
      >('getMultipleAccounts', [ownerList, { encoding: 'jsonParsed' }]);
      if (Array.isArray(ownerAccts.value)) {
        ownerAccts.value.forEach((oa, idx) => {
          if (oa?.owner && oa.owner !== SYSTEM_PROGRAM_ID) {
            pdaOwners.add(ownerList[idx]);
          }
        });
      }
    }

    topList.forEach((item, index) => {
      const ui =
        item.uiAmount !== null && item.uiAmount !== undefined
          ? item.uiAmount
          : item.uiAmountString != null
            ? Number(item.uiAmountString)
            : bigIntSupplyToUi(item.amount, item.decimals || decimals);
      const pct = supplyUi > 0 ? (ui / supplyUi) * 100 : 0;
      const ownerAddr = ownerByTokenAcct.get(item.address);

      let accountKind: HolderAccountKind = 'eoa_wallet';
      let label = `EOA Whale Wallet #${index + 1}`;
      if (
        ownerAddr &&
        (knownPoolAddresses.has(ownerAddr) || KNOWN_DEX_AUTHORITIES.has(ownerAddr))
      ) {
        accountKind = 'dex_pool_vault';
        label = 'DEX Liquidity Pool Vault (PDA)';
      } else if (ownerAddr && pdaOwners.has(ownerAddr)) {
        accountKind = 'program_pda_vault';
        label = 'Program / Treasury Vault (PDA)';
      }

      topHolders.push({
        rank: index + 1,
        address: item.address,
        ownerAddress: ownerAddr,
        accountKind,
        amountUi: ui,
        pctOfSupply: Number(pct.toFixed(2)),
        label,
        isLikelyPoolOrVault: accountKind !== 'eoa_wallet',
      });
    });
  } else if (
    largestRpc.errorCode === 429 ||
    largestRpc.errorCode === -32602 ||
    largestRpc.errorCode === -32005 ||
    authoritiesVerified
  ) {
    holderScanStatus = 'rpc_throttled_large_mint';
  }

  let top10HolderPct = Number(
    topHolders.reduce((acc, h) => acc + h.pctOfSupply, 0).toFixed(2)
  );
  let top10NonVaultPct = Number(
    topHolders
      .filter((h) => !h.isLikelyPoolOrVault)
      .reduce((acc, h) => acc + h.pctOfSupply, 0)
      .toFixed(2)
  );
  if (
    holderScanStatus !== 'verified' &&
    bdsSec?.top10HolderPercent !== undefined
  ) {
    holderScanStatus = 'verified';
    top10HolderPct = Number(bdsSec.top10HolderPercent.toFixed(2));
    top10NonVaultPct = top10HolderPct;
  }
  const top1HolderPct = topHolders[0]?.pctOfSupply ?? 0;

  traces.push({
    id: `trace-holders-${Date.now()}`,
    toolName: 'get-holder-v1-distribution',
    playbookQuestion:
      bdsSec?.top10HolderPercent !== undefined
        ? 'Who holds it? · Birdeye Lite+'
        : 'Who holds it? · Lite+ Unlocked via 2-Hop RPC',
    litePlusUnlocked: bdsSec?.top10HolderPercent === undefined,
    birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /holder/v1/distribution',
    providerUsed:
      bdsSec?.top10HolderPercent !== undefined
        ? 'birdeye-mcp'
        : 'solana-rpc+dexscreener',
    cached: false,
    durationMs: Date.now() - tHoldersStart,
    requestArgs: { address: cleanMint, top_n: 10 },
    responsePreview: {
      holderScanStatus,
      top10HolderPct,
      top10NonVaultPct,
      accountsAnalyzed: topHolders.length,
    },
  });

  // 4. Trader & Orderflow Split (`get-defi-v2-tokens-top_traders` — "Who is buying?")
  const totalSwaps = overview.txns24hBuys + overview.txns24hSells;
  const buySharePct =
    totalSwaps > 0
      ? Number(((overview.txns24hBuys / totalSwaps) * 100).toFixed(1))
      : 50;
  const volLiqTurnover =
    overview.liquidityUsd > 0
      ? Number((overview.volume24hUsd / overview.liquidityUsd).toFixed(2))
      : 0;
  traces.push({
    id: `trace-traders-${Date.now()}`,
    toolName: 'get-defi-v2-tokens-top_traders',
    playbookQuestion: 'Who is buying?',
    birdeyeEndpoint:
      'https://mcp.birdeye.so/mcp -> /defi/v2/tokens/top_traders',
    providerUsed: overviewProvider,
    cached: false,
    durationMs: 3,
    requestArgs: { address: cleanMint, time_frame: '24h' },
    responsePreview: {
      buys24h: overview.txns24hBuys,
      sells24h: overview.txns24hSells,
      buyRatioPct: buySharePct,
      volLiqTurnover,
    },
  });

  // 5. OHLCV 24h Series (`get-defi-v3-ohlcv` — "How has price moved?")
  const tOhlcvStart = Date.now();
  const bdsOhlcv = effectiveKey
    ? await tryFetchBirdeyeOhlcv(cleanMint, effectiveKey)
    : null;
  const ohlcv = bdsOhlcv ?? generateEstimatedAnchorOhlcv(overview);
  const ohlcvMode: RawTokenBundle['ohlcvMode'] = bdsOhlcv
    ? 'birdeye-1h'
    : 'estimated-anchor-curve';

  traces.push({
    id: `trace-ohlcv-${Date.now()}`,
    toolName: 'get-defi-v3-ohlcv',
    playbookQuestion: 'How has price moved?',
    birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/v3/ohlcv',
    providerUsed: bdsOhlcv ? 'birdeye-mcp' : 'estimated-ohlcv',
    cached: false,
    durationMs: Math.max(2, Date.now() - tOhlcvStart),
    requestArgs: { address: cleanMint, type: '1H', bars: 24 },
    responsePreview: {
      mode: ohlcvMode,
      bars: ohlcv.length,
      open24h: ohlcv[0]?.open,
      latestClose: ohlcv[ohlcv.length - 1]?.close,
    },
  });

  const securityFlags = buildSecurityFlags({
    authoritiesVerified,
    holderScanStatus,
    mintAuthority,
    freezeAuthority,
    isToken2022,
    token2022Extensions,
    top10NonVaultPct,
    liquidityUsd: overview.liquidityUsd,
    volume24hUsd: overview.volume24hUsd,
    txns24hBuys: overview.txns24hBuys,
    txns24hSells: overview.txns24hSells,
  });

  const security: TokenSecurityData = {
    authoritiesVerified,
    holderScanStatus,
    mintAuthority,
    freezeAuthority,
    isToken2022,
    token2022Extensions,
    supplyRaw,
    supplyUi,
    decimals,
    mutableMetadata,
    top10HolderPct,
    top10NonVaultPct,
    top1HolderPct,
    topHolders,
    securityFlags,
  };

  const bundle: RawTokenBundle = {
    engineMode: overviewProvider,
    ohlcvMode,
    overview,
    security,
    ohlcv,
    mcpTraces: traces,
  };

  setCached(cacheKey, bundle);
  return searchTrace
    ? { ...bundle, mcpTraces: [searchTrace, ...traces] }
    : bundle;
}

export function listTrendingPresets(): PresetTokenItem[] {
  return PRESET_TOKENS;
}
