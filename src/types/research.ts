export type DataProviderKind =
  | 'birdeye-mcp'
  | 'solana-rpc+dexscreener'
  | 'estimated-ohlcv'
  | 'verified-snapshot';

export type HolderAccountKind =
  | 'dex_pool_vault'
  | 'program_pda_vault'
  | 'eoa_wallet';

export type HolderScanStatus =
  | 'verified'
  | 'rpc_throttled_large_mint'
  | 'unavailable';

export type PlaybookToolName =
  | 'get-defi-v3-search'
  | 'get-defi-token_overview'
  | 'get-defi-token_security'
  | 'get-holder-v1-distribution'
  | 'get-defi-v2-tokens-top_traders'
  | 'get-defi-v3-ohlcv';

export interface McpToolCallTrace {
  id: string;
  toolName: PlaybookToolName;
  playbookQuestion: string;
  litePlusUnlocked?: boolean;
  birdeyeEndpoint: string;
  providerUsed: DataProviderKind;
  cached: boolean;
  durationMs: number;
  requestArgs: Record<string, unknown>;
  responsePreview: Record<string, unknown>;
}

export interface TokenOverviewData {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  logoURI?: string;
  priceUsd: number;
  priceChange5m: number;
  priceChange1h: number;
  priceChange6h: number;
  priceChange24h: number;
  volume24hUsd: number;
  liquidityUsd: number;
  fdvUsd: number;
  marketCapUsd: number;
  txns24hBuys: number;
  txns24hSells: number;
  primaryDex: string;
  pairAddress: string;
  pairCreatedAt?: number;
  websites?: string[];
  socials?: { type: string; url: string }[];
}

export interface TopHolderEntry {
  rank: number;
  address: string;
  ownerAddress?: string;
  accountKind: HolderAccountKind;
  amountUi: number;
  pctOfSupply: number;
  label?: string;
  isLikelyPoolOrVault: boolean;
}

export interface SecurityFlag {
  code: string;
  severity: 'pass' | 'info' | 'warn' | 'critical';
  label: string;
  detail: string;
}

export interface Token2022ExtensionAudit {
  hasPermanentDelegate: boolean;
  permanentDelegate: string | null;
  transferFeeBps: number | null;
  defaultAccountStateFrozen: boolean;
  extensionNames: string[];
}

export interface TokenSecurityData {
  authoritiesVerified: boolean;
  holderScanStatus: HolderScanStatus;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isToken2022: boolean;
  token2022Extensions?: Token2022ExtensionAudit;
  supplyRaw: string;
  supplyUi: number;
  decimals: number;
  mutableMetadata: boolean | null;
  top10HolderPct: number;
  top10NonVaultPct: number;
  top1HolderPct: number;
  topHolders: TopHolderEntry[];
  securityFlags: SecurityFlag[];
}

export interface OhlcvPoint {
  timestamp: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isEstimated?: boolean;
}

export interface RiskPillarScore {
  score: number;
  max: number;
  label: string;
  summary: string;
}

export interface RiskBreakdown {
  overallScore: number;
  riskLevel: 'LOW_RISK' | 'MODERATE_RISK' | 'ELEVATED_RISK' | 'CRITICAL_RISK';
  verdict:
    | 'STRONG_FUNDAMENTALS'
    | 'WATCHLIST_CANDIDATE'
    | 'SPECULATIVE_CAUTION'
    | 'HIGH_RUG_DANGER';
  pillars: {
    authoritySafety: RiskPillarScore;
    holderDistribution: RiskPillarScore;
    liquidityDepth: RiskPillarScore;
    marketMomentum: RiskPillarScore;
  };
}

export interface AiResearchMemo {
  headline: string;
  executiveSummary: string;
  bullishSignals: string[];
  riskWarnings: string[];
  actionablePlaybook: string;
  agentConfidencePct: number;
}

export interface FullTokenResearchReport {
  generatedAt: string;
  engineMode: DataProviderKind;
  ohlcvMode: 'birdeye-1h' | 'estimated-anchor-curve';
  overview: TokenOverviewData;
  security: TokenSecurityData;
  ohlcv: OhlcvPoint[];
  risk: RiskBreakdown;
  memo: AiResearchMemo;
  mcpTraces: McpToolCallTrace[];
}

export interface PresetTokenItem {
  symbol: string;
  name: string;
  address: string;
  tag: string;
  category: 'DeFi' | 'Meme' | 'Infra' | 'RiskDemo';
}

export interface PlaybookToolMapping {
  question: string;
  tool: PlaybookToolName;
  tier: 'Free' | 'Lite+ (Unlocked Free via Solana RPC)';
  solscopeUpgrade: string;
}

export interface WorkshopTakeawaysConfig {
  program: string;
  sessionTitle: string;
  sessionDate: string;
  speaker: string;
  builderHandle: string;
  githubUsername: string;
  birdeyeMcpEndpoint: string;
  keyTakeaways: string[];
  blockerStory: {
    stuckOn: string;
    breakthrough: string;
  };
  liveStreamObservation: string;
  slide11Playbook: PlaybookToolMapping[];
}

export interface McpSelfTestResult {
  ok: boolean;
  executedAt: string;
  durationMs: number;
  serverName: string;
  registeredTools: string[];
  searchCheck: {
    query: string;
    resolvedMint: string;
    resolvedSymbol: string;
  };
  liveCheck: {
    mint: string;
    symbol: string;
    authoritiesVerified: boolean;
    mintAuthority: string | null;
    freezeAuthority: string | null;
    overallScore: number;
  };
  adversarialCheck: {
    symbol: string;
    overallScore: number;
    verdict: string;
    criticalFlags: string[];
  };
  coreAuditCodeSnippet: string;
}
