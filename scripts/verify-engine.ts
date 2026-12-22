import { runTokenResearchAgent, answerCopilotQuestion } from '../src/engine/researchAgent.ts';
import { getActiveProxyStatus } from '../src/engine/httpClient.ts';

async function main() {
  console.log('Network Dispatcher:', getActiveProxyStatus());

  // 1. Live Mainnet Test: Jupiter (JUP)
  const jupMint = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
  console.log('\n--- Testing Live Solana Mainnet Token: JUP ---');
  const jup = await runTokenResearchAgent(jupMint);
  console.log({
    symbol: jup.overview.symbol,
    priceUsd: jup.overview.priceUsd,
    liquidityUsd: Math.round(jup.overview.liquidityUsd),
    volume24hUsd: Math.round(jup.overview.volume24hUsd),
    mintAuthority: jup.security.mintAuthority,
    freezeAuthority: jup.security.freezeAuthority,
    top10HolderPct: jup.security.top10HolderPct,
    top10NonVaultPct: jup.security.top10NonVaultPct,
    safetyScore: jup.risk.overallScore,
    verdict: jup.risk.verdict,
    mcpTraceCount: jup.mcpTraces.length,
  });
  console.log('Copilot Answer:', answerCopilotQuestion(jup, 'Is JUP safe from rug pulls?'));

  // 2. Adversarial Risk Test: RUGSIM
  console.log('\n--- Testing Adversarial Risk Fixture: RUGSIM ---');
  const rug = await runTokenResearchAgent('RugSim9999999999999999999999999999999999999');
  console.log({
    symbol: rug.overview.symbol,
    safetyScore: rug.risk.overallScore,
    verdict: rug.risk.verdict,
    criticalFlags: rug.security.securityFlags.filter((f) => f.severity === 'critical').map((f) => f.code),
  });

  if (jup.overview.priceUsd <= 0) {
    throw new Error('Expected live JUP priceUsd > 0');
  }
  if (jup.risk.overallScore < 60) {
    throw new Error(`Expected JUP safetyScore >= 60, got ${jup.risk.overallScore}`);
  }
  if (rug.risk.overallScore > 30) {
    throw new Error(`Expected RUGSIM safetyScore <= 30, got ${rug.risk.overallScore}`);
  }

  console.log('\n✅ ALL ENGINE & MCP PIPELINE ASSERTIONS PASSED!');
}

main().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
