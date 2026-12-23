import {
  bigIntSupplyToUi,
  parseToken2022Extensions,
} from '../src/engine/birdeyeAdapter.ts';
import { scoreTokenRisk } from '../src/engine/riskScorer.ts';
import {
  answerCopilotQuestion,
  formatCleanUsd,
  runTokenResearchAgent,
} from '../src/engine/researchAgent.ts';
import { getActiveProxyStatus } from '../src/engine/httpClient.ts';
import { runMcpProtocolSelfTest } from '../src/mcp/server.ts';
import { isValidSolanaMintOrFixture } from '../src/engine/presets.ts';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function main() {
  console.log('Network Dispatcher:', getActiveProxyStatus());

  // 1. Unit Assertions: USD Formatting, BigInt Overflow Safety, Base58 Validation, Fail-Closed Cap
  assert(
    formatCleanUsd(995_000_000) === '$995.00M',
    `Expected $995.00M, got ${formatCleanUsd(995_000_000)}`
  );
  assert(
    formatCleanUsd(0.00001842) === '$0.00001842',
    `Expected non-scientific micro-cap price, got ${formatCleanUsd(0.00001842)}`
  );
  assert(formatCleanUsd(0) === '$0.00', 'Expected $0.00 on zero');

  // BONK raw supply ~8.88e18 (> Number.MAX_SAFE_INTEGER 9.007e15) with 5 decimals
  const bonkUi = bigIntSupplyToUi('8887243368635290734', 5);
  assert(
    bonkUi > 88_872_433_686_000 && bonkUi < 88_872_433_687_000,
    `BigInt supply overflow guard failed: ${bonkUi}`
  );

  assert(
    !isValidSolanaMintOrFixture('not-a-valid-base58-mint!!!'),
    'Invalid Base58 string should be rejected'
  );

  const extParsed = parseToken2022Extensions([
    {
      extension: 'permanentDelegate',
      state: { delegate: 'DelegateKey11111111111111111111111111111' },
    },
    {
      extension: 'transferFeeConfig',
      state: { newerTransferFee: { transferFeeBasisPoints: 2500 } },
    },
  ]);
  assert(
    Boolean(extParsed?.hasPermanentDelegate && extParsed?.transferFeeBps === 2500),
    'Token-2022 extension parser failed'
  );

  // Fail-closed RPC test: when authoritiesVerified === false, score MUST cap <= 55 (never 90/100)
  const jup = await runTokenResearchAgent(
    'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
  );
  const unverifiedRisk = scoreTokenRisk(jup.overview, {
    ...jup.security,
    authoritiesVerified: false,
  });
  assert(
    unverifiedRisk.overallScore <= 55,
    `Fail-closed cap failed: got ${unverifiedRisk.overallScore}`
  );

  console.log('\n--- Live Mainnet Verification: JUP & BONK ---');
  const bonk = await runTokenResearchAgent(
    'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
  );
  console.log('JUP:', {
    priceUsd: jup.overview.priceUsd,
    liquidityUsd: Math.round(jup.overview.liquidityUsd),
    authoritiesVerified: jup.security.authoritiesVerified,
    supplyRaw: jup.security.supplyRaw,
    safetyScore: jup.risk.overallScore,
    verdict: jup.risk.verdict,
    mcpTraces: jup.mcpTraces.length,
  });
  console.log('BONK:', {
    priceUsd: bonk.overview.priceUsd,
    supplyRaw: bonk.security.supplyRaw,
    supplyUi: Math.round(bonk.security.supplyUi),
    safetyScore: bonk.risk.overallScore,
  });
  assert(jup.security.authoritiesVerified, 'Expected JUP authoritiesVerified=true');
  assert(jup.mcpTraces.length === 5, `Expected 5 answer Playbook MCP traces on direct JUP mint, got ${jup.mcpTraces.length}`);

  // Verify symbol query ("JUP") triggers Tool #1 `get-defi-v3-search` + 5 answer tools = all 6 Playbook tools!
  const jupBySymbol = await runTokenResearchAgent('JUP');
  assert(
    jupBySymbol.mcpTraces.length === 6 &&
      jupBySymbol.mcpTraces[0].toolName === 'get-defi-v3-search',
    'Expected symbol search to chain all 6 Slide-11 Playbook tools starting with get-defi-v3-search'
  );
  assert(
    BigInt(bonk.security.supplyRaw) > BigInt(Number.MAX_SAFE_INTEGER),
    'Expected BONK raw supply > MAX_SAFE_INTEGER'
  );
  console.log(
    'Copilot Token-2022 check:',
    answerCopilotQuestion(jup, 'Does JUP have Token-2022 tax extensions?')
  );

  // 2. Real @modelcontextprotocol/sdk Client <-> McpServer InMemoryTransport Handshake
  console.log('\n--- MCP JSON-RPC In-Memory Protocol Self-Test ---');
  const selfTest = await runMcpProtocolSelfTest();
  console.log(selfTest);
  assert(
    selfTest.registeredTools.length === 7,
    `Expected 7 registered MCP tools (6 Playbook + 1 Orchestrator), got ${selfTest.registeredTools.length}`
  );
  assert(
    selfTest.searchCheck.resolvedMint === 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    'Expected get-defi-v3-search to resolve JUP mint'
  );
  assert(
    selfTest.adversarialCheck.overallScore <= 22,
    `Expected RUGSIM score <= 22, got ${selfTest.adversarialCheck.overallScore}`
  );
  assert(
    selfTest.adversarialCheck.criticalFlags.includes('TOKEN2022_PERM_DELEGATE'),
    'Expected RUGSIM to trigger TOKEN2022_PERM_DELEGATE'
  );

  console.log('\n✅ ALL PROTOCOL, FAIL-CLOSED, BIGINT, TOKEN-2022 & MCP HANDSHAKE TESTS PASSED!');
}

main().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
