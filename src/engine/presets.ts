import type { FullTokenResearchReport, PresetTokenItem } from '../types/research.ts';

export const PRESET_TOKENS: PresetTokenItem[] = [
  {
    symbol: 'JUP',
    name: 'Jupiter',
    address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    tag: 'DeFi Blue-Chip',
    category: 'DeFi',
  },
  {
    symbol: 'BONK',
    name: 'Bonk',
    address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    tag: 'Community Meme',
    category: 'Meme',
  },
  {
    symbol: 'RAY',
    name: 'Raydium',
    address: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    tag: 'AMM Liquidity',
    category: 'DeFi',
  },
  {
    symbol: 'JTO',
    name: 'Jito',
    address: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
    tag: 'MEV & Liquid Staking',
    category: 'Infra',
  },
  {
    symbol: 'RUGSIM',
    name: 'ShadowPump Honeypot (Risk Audit Test)',
    address: 'RugSim9999999999999999999999999999999999999',
    tag: 'Active Freeze + Whale Alert',
    category: 'RiskDemo',
  },
];

/**
 * Deterministic high-risk adversarial test fixture ("RUGSIM") so developers and judges
 * can immediately verify how SolScope MCP catches active Mint/Freeze authorities,
 * extreme top-holder concentration (78.4%), and wash-traded thin liquidity without touching dangerous contracts.
 */
export function buildAdversarialRiskFixture(): Omit<
  FullTokenResearchReport,
  'risk' | 'memo'
> {
  const now = Date.now();
  const points = Array.from({ length: 24 }, (_, idx) => {
    const t = now - (23 - idx) * 3600_000;
    const base = idx < 16 ? 0.00042 * (1 + idx * 0.14) : 0.0031 * Math.pow(0.76, idx - 15);
    const open = Number(base.toFixed(6));
    const close = Number((base * (idx < 16 ? 1.11 : 0.81)).toFixed(6));
    const high = Number((Math.max(open, close) * 1.09).toFixed(6));
    const low = Number((Math.min(open, close) * 0.91).toFixed(6));
    return {
      timestamp: t,
      label: new Date(t).toISOString().slice(11, 16),
      open,
      high,
      low,
      close,
      volume: Math.round(18_000 + (idx === 16 ? 410_000 : idx * 6_500)),
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    engineMode: 'verified-snapshot',
    overview: {
      address: 'RugSim9999999999999999999999999999999999999',
      symbol: 'RUGSIM',
      name: 'ShadowPump Honeypot (Adversarial Audit Case)',
      decimals: 6,
      priceUsd: 0.000384,
      priceChange5m: -14.8,
      priceChange1h: -42.6,
      priceChange6h: -68.2,
      priceChange24h: 112.4,
      volume24hUsd: 1_420_000,
      liquidityUsd: 14_800,
      fdvUsd: 3_840_000,
      marketCapUsd: 3_840_000,
      txns24hBuys: 3_840,
      txns24hSells: 142,
      primaryDex: 'raydium',
      pairAddress: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
      pairCreatedAt: now - 7 * 3600_000,
    },
    security: {
      mintAuthority: '7fH9kDeployerMintAuthActive1111111111111111',
      freezeAuthority: '7fH9kDeployerFreezeAuthActive11111111111111',
      isToken2022: true,
      supplyUi: 10_000_000_000,
      decimals: 6,
      mutableMetadata: true,
      top10HolderPct: 82.6,
      top10NonVaultPct: 78.4,
      top1HolderPct: 34.2,
      topHolders: [
        {
          rank: 1,
          address: '7fH9kDeployerWalletClusterA1111111111111111',
          amountUi: 3_420_000_000,
          pctOfSupply: 34.2,
          label: 'Creator / Insider Wallet #1',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 2,
          address: '8mK2pInsiderSniperClusterB22222222222222222',
          amountUi: 1_960_000_000,
          pctOfSupply: 19.6,
          label: 'Bundled Sniper #2',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 3,
          address: '3vR8zInsiderSniperClusterC33333333333333333',
          amountUi: 1_240_000_000,
          pctOfSupply: 12.4,
          label: 'Bundled Sniper #3',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 4,
          address: '5nT4qInsiderSniperClusterD44444444444444444',
          amountUi: 710_000_000,
          pctOfSupply: 7.1,
          label: 'Insider Wallet #4',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 5,
          address: '2wQ7xInsiderSniperClusterE55555555555555555',
          amountUi: 510_000_000,
          pctOfSupply: 5.1,
          label: 'Insider Wallet #5',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 6,
          address: '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1',
          amountUi: 420_000_000,
          pctOfSupply: 4.2,
          label: 'Raydium LP Pool Vault',
          isLikelyPoolOrVault: true,
        },
      ],
      securityFlags: [
        {
          code: 'MINT_AUTH_ACTIVE',
          severity: 'critical',
          label: 'Mint Authority ACTIVE',
          detail: 'Deployer can mint unlimited new tokens and dilute LP to zero.',
        },
        {
          code: 'FREEZE_AUTH_ACTIVE',
          severity: 'critical',
          label: 'Freeze Authority ACTIVE (Honeypot Alert)',
          detail: 'Authority can freeze buyer token accounts — classic honeypot mechanism (3,840 buys vs only 142 sells).',
        },
        {
          code: 'INSIDER_CONCENTRATION',
          severity: 'critical',
          label: 'Top-10 Non-LP Concentration 78.4%',
          detail: 'Top 5 non-pool wallets control 78.4% of total supply.',
        },
        {
          code: 'THIN_LIQUIDITY_WASH',
          severity: 'warn',
          label: 'Abnormal Vol/Liquidity Ratio (95.9x)',
          detail: '$1.42M 24h volume on only $14.8K liquidity indicates artificial wash volume or imminent LP pull.',
        },
      ],
    },
    ohlcv: points,
    mcpTraces: [
      {
        id: 'trace-rugsim-1',
        toolName: 'birdeye_token_overview',
        birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/token_overview',
        providerUsed: 'verified-snapshot',
        cached: false,
        durationMs: 12,
        requestArgs: { address: 'RugSim9999999999999999999999999999999999999', chain: 'solana' },
        responsePreview: { symbol: 'RUGSIM', price: 0.000384, liquidity: 14800, volume24h: 1420000 },
      },
      {
        id: 'trace-rugsim-2',
        toolName: 'birdeye_token_security',
        birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/token_security',
        providerUsed: 'verified-snapshot',
        cached: false,
        durationMs: 9,
        requestArgs: { address: 'RugSim9999999999999999999999999999999999999', chain: 'solana' },
        responsePreview: {
          mintAuthority: 'ACTIVE',
          freezeAuthority: 'ACTIVE',
          top10NonVaultPct: 78.4,
        },
      },
    ],
  };
}
