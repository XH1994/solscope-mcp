export type DataProviderKind =
  | 'birdeye-mcp'
  | 'solana-rpc+dexscreener'
  | 'verified-snapshot';

export interface McpToolCallTrace {
  id: string;
  toolName:
    | 'birdeye_token_overview'
    | 'birdeye_token_security'
    | 'birdeye_ohlcv'
    | 'birdeye_holder_distribution'
    | 'birdeye_trending_tokens';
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

export interface TokenSecurityData {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isToken2022: boolean;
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
  customLiveNote: string;
}
