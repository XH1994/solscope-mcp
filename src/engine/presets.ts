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
    symbol: 'ORCA',
    name: 'Orca',
    address: 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE',
    tag: 'CLMM DEX',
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
    symbol: 'RUGSIM',
    name: 'ShadowPump Honeypot (Token-2022 Trap)',
    address: 'RugSim9999999999999999999999999999999999999',
    tag: 'Freeze + 25% Tax Trap',
    category: 'RiskDemo',
  },
];

export const ADVERSARIAL_MINT = 'RugSim9999999999999999999999999999999999999';

const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidSolanaMintOrFixture(address: string): boolean {
  const trimmed = address.trim();
  return trimmed === ADVERSARIAL_MINT || BASE58_REGEX.test(trimmed);
}

/**
 * Deterministic adversarial stress-test fixture ("RUGSIM") demonstrating how SolScope MCP
 * catches active SPL Mint/Freeze authorities, Token-2022 permanentDelegate + 25% transfer fee traps,
 * extreme top-holder insider concentration (78.4%), and 96.4% buy-only honeypot orderflow.
 */
export function buildAdversarialRiskFixture(): Omit<
  FullTokenResearchReport,
  'risk' | 'memo'
> {
  const now = Date.now();
  const points = Array.from({ length: 24 }, (_, idx) => {
    const t = now - (23 - idx) * 3600_000;
    const base =
      idx < 16
        ? 0.00042 * (1 + idx * 0.14)
        : 0.0031 * Math.pow(0.76, idx - 15);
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
      isEstimated: false,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    engineMode: 'verified-snapshot',
    ohlcvMode: 'estimated-anchor-curve',
    overview: {
      address: ADVERSARIAL_MINT,
      symbol: 'RUGSIM',
      name: 'ShadowPump Honeypot (Token-2022 Audit Case)',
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
      authoritiesVerified: true,
      holderScanStatus: 'verified',
      mintAuthority: '7fH9kDeployerMintAuthActive1111111111111111',
      freezeAuthority: '7fH9kDeployerFreezeAuthActive11111111111111',
      isToken2022: true,
      token2022Extensions: {
        hasPermanentDelegate: true,
        permanentDelegate: '7fH9kDeployerPermDelegate111111111111111111',
        transferFeeBps: 2500,
        defaultAccountStateFrozen: false,
        extensionNames: ['permanentDelegate', 'transferFeeConfig'],
      },
      supplyRaw: '10000000000000000',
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
          ownerAddress: '7fH9kDeployerEOAOwnerA111111111111111111111',
          accountKind: 'eoa_wallet',
          amountUi: 3_420_000_000,
          pctOfSupply: 34.2,
          label: 'EOA Whale / Deployer #1',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 2,
          address: '8mK2pInsiderSniperClusterB22222222222222222',
          ownerAddress: '8mK2pInsiderEOAOwnerB2222222222222222222222',
          accountKind: 'eoa_wallet',
          amountUi: 1_960_000_000,
          pctOfSupply: 19.6,
          label: 'EOA Bundled Sniper #2',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 3,
          address: '3vR8zInsiderSniperClusterC33333333333333333',
          ownerAddress: '3vR8zInsiderEOAOwnerC3333333333333333333333',
          accountKind: 'eoa_wallet',
          amountUi: 1_240_000_000,
          pctOfSupply: 12.4,
          label: 'EOA Bundled Sniper #3',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 4,
          address: '5nT4qInsiderSniperClusterD44444444444444444',
          ownerAddress: '5nT4qInsiderEOAOwnerD4444444444444444444444',
          accountKind: 'eoa_wallet',
          amountUi: 710_000_000,
          pctOfSupply: 7.1,
          label: 'EOA Insider Wallet #4',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 5,
          address: '2wQ7xInsiderSniperClusterE55555555555555555',
          ownerAddress: '2wQ7xInsiderEOAOwnerE5555555555555555555555',
          accountKind: 'eoa_wallet',
          amountUi: 510_000_000,
          pctOfSupply: 5.1,
          label: 'EOA Insider Wallet #5',
          isLikelyPoolOrVault: false,
        },
        {
          rank: 6,
          address: '9vL3pRaydiumVaultTokenAcct66666666666666666',
          ownerAddress: '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1',
          accountKind: 'dex_pool_vault',
          amountUi: 420_000_000,
          pctOfSupply: 4.2,
          label: 'Raydium V4 Pool Vault (PDA)',
          isLikelyPoolOrVault: true,
        },
      ],
      securityFlags: [
        {
          code: 'MINT_AUTH_ACTIVE',
          severity: 'critical',
          label: 'Mint Authority ACTIVE',
          detail: 'Deployer can mint unlimited supply and drain DEX liquidity.',
        },
        {
          code: 'FREEZE_AUTH_ACTIVE',
          severity: 'critical',
          label: 'Freeze Authority ACTIVE (Honeypot Alert)',
          detail: 'Deployer can freeze buyer token accounts (3,840 buys vs 142 sells — 96.4% buy asymmetry).',
        },
        {
          code: 'TOKEN2022_PERM_DELEGATE',
          severity: 'critical',
          label: 'Token-2022 Permanent Delegate ACTIVE',
          detail: 'Permanent delegate key can transfer or burn tokens from ANY holder wallet without approval.',
        },
        {
          code: 'TOKEN2022_HIGH_TAX',
          severity: 'critical',
          label: 'Token-2022 Transfer Fee: 25.00% (2500 bps)',
          detail: 'Confiscatory 25% transfer tax configured in Token-2022 transferFeeConfig extension.',
        },
        {
          code: 'INSIDER_CONCENTRATION',
          severity: 'critical',
          label: 'Top-10 Non-Vault EOA Concentration 78.4%',
          detail: 'Top 5 EOA wallets control 78.4% of supply (excluding Raydium V4 LP vault).',
        },
      ],
    },
    ohlcv: points,
    mcpTraces: [
      {
        id: 'trace-rugsim-1',
        toolName: 'get-defi-token_overview',
        playbookQuestion: 'Is it alive?',
        birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/token_overview',
        providerUsed: 'verified-snapshot',
        cached: false,
        durationMs: 4,
        requestArgs: { address: ADVERSARIAL_MINT, chain: 'solana' },
        responsePreview: { symbol: 'RUGSIM', priceUsd: 0.000384, liquidityUsd: 14800, volume24hUsd: 1420000 },
      },
      {
        id: 'trace-rugsim-2',
        toolName: 'get-defi-token_security',
        playbookQuestion: 'Is it safe? · Lite+ Unlocked',
        litePlusUnlocked: true,
        birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/token_security',
        providerUsed: 'verified-snapshot',
        cached: false,
        durationMs: 5,
        requestArgs: { address: ADVERSARIAL_MINT, chain: 'solana' },
        responsePreview: {
          mintAuthority: 'ACTIVE',
          freezeAuthority: 'ACTIVE',
          permanentDelegate: 'ACTIVE',
          transferFeeBps: 2500,
        },
      },
      {
        id: 'trace-rugsim-3',
        toolName: 'get-holder-v1-distribution',
        playbookQuestion: 'Who holds it? · Lite+ Unlocked',
        litePlusUnlocked: true,
        birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /holder/v1/distribution',
        providerUsed: 'verified-snapshot',
        cached: false,
        durationMs: 4,
        requestArgs: { address: ADVERSARIAL_MINT, top_n: 10 },
        responsePreview: { top10HolderPct: 82.6, top10NonVaultPct: 78.4, accountsAnalyzed: 6 },
      },
      {
        id: 'trace-rugsim-4',
        toolName: 'get-defi-v2-tokens-top_traders',
        playbookQuestion: 'Who is buying?',
        birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/v2/tokens/top_traders',
        providerUsed: 'verified-snapshot',
        cached: false,
        durationMs: 3,
        requestArgs: { address: ADVERSARIAL_MINT, time_frame: '24h' },
        responsePreview: { buys24h: 3840, sells24h: 142, buyRatioPct: 96.4, volLiqTurnover: 95.95 },
      },
      {
        id: 'trace-rugsim-5',
        toolName: 'get-defi-v3-ohlcv',
        playbookQuestion: 'How has price moved?',
        birdeyeEndpoint: 'https://mcp.birdeye.so/mcp -> /defi/v3/ohlcv',
        providerUsed: 'verified-snapshot',
        cached: false,
        durationMs: 2,
        requestArgs: { address: ADVERSARIAL_MINT, type: '1H', bars: 24 },
        responsePreview: { bars: 24, open24h: points[0]?.open, latestClose: points[23]?.close },
      },
    ],
  };
}
