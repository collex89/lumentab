/**
 * A deliberately broken agent, for watching LumenTab catch it. It needs a price, but the API it
 * pays never sends one, so it pays and asks again. A real agent with this bug would never stop.
 * This one stops after MAX_PAYMENTS.
 *
 * With --check, it asks LumenTab's MCP server about itself after each payment, and stops when told
 * that it's looping.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { X402_PRICES } from '@lumentab/api/demo/paid-api';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { buildDemoApi, createDemoAgent } from './x402.js';

const MAX_PAYMENTS = 20;
const checksItself = process.argv.includes('--check');
const LUMENTAB_API = process.env.LUMENTAB_API_URL ?? 'http://localhost:3001';

interface Loop {
  amount: string;
  payments: number;
  dailyCost: string;
  startedAt: string;
  isRunning: boolean;
}

const agent = createDemoAgent();
const released = Date.now();
const secondsSince = (time: number) => ((Date.now() - time) / 1000).toFixed(1);
const log = (message: string) => console.log(`${secondsSince(released).padStart(6)}s  ${message}`);

/** When each payment was confirmed to the agent. */
const paidAt: number[] = [];

/** Asks LumenTab about the agent every second until it reports this loop. */
async function watchLumenTab(signal: AbortSignal): Promise<boolean> {
  while (!signal.aborted) {
    const statement = await fetch(`${LUMENTAB_API}/agents/${agent.address}/statement`, { signal })
      .then(async (response) => (response.ok ? await response.json() : null))
      .catch(() => null);
    const loop = (statement as { loops: Loop[] } | null)?.loops.find(
      ({ isRunning, startedAt }) => isRunning && Date.parse(startedAt) > released - 10_000,
    );
    if (loop) {
      const tenth = paidAt[9];
      log(
        `CAUGHT by LumenTab after ${loop.payments} payments` +
          (tenth ? `, ${secondsSince(tenth)}s after the tenth was confirmed.` : '.') +
          ` 24 hours at this speed would cost ${Number(loop.dailyCost).toFixed(2)} USDC.`,
      );
      return true;
    }
    await sleep(1000, undefined, { signal }).catch(() => undefined);
  }
  return false;
}

/** Asks LumenTab, over MCP, whether this agent is looping. Returns its advice if so. */
async function findLoop(lumentab: Client): Promise<string | null> {
  const { structuredContent } = await lumentab.callTool({
    name: 'check_spending',
    arguments: { address: agent.address },
  });
  const { isLooping, advice } = structuredContent as { isLooping: boolean; advice: string };
  return isLooping ? advice : null;
}

const reachable = await fetch(`${LUMENTAB_API}/health`).then(
  ({ ok }) => ok,
  () => false,
);
if (!reachable) {
  throw new Error(`LumenTab isn't running at ${LUMENTAB_API}. Start it with pnpm dev first.`);
}

const lumentab = new Client({ name: 'runaway-agent', version: '1.0.0' });
if (checksItself) {
  await lumentab.connect(new StreamableHTTPClientTransport(new URL('/mcp', LUMENTAB_API)));
}

const api = buildDemoApi();
const baseUrl = await api.listen({ port: 0, host: '127.0.0.1' });
const watching = new AbortController();
const caught = watchLumenTab(watching.signal);

log(
  `Released ${agent.address}, capped at ${MAX_PAYMENTS} payments` +
    (checksItself ? ', checking itself with LumenTab' : ''),
);
try {
  let price: unknown;
  while (price === undefined) {
    if (paidAt.length === MAX_PAYMENTS) {
      log('Reached its cap. Without one it would still be paying.');
      break;
    }
    const { body, hash } = await agent.buy(`${baseUrl}/quote`);
    paidAt.push(Date.now());
    log(`Payment ${paidAt.length}: ${X402_PRICES['/quote']} USDC, tx ${hash.slice(0, 8)}`);
    const advice = checksItself ? await findLoop(lumentab) : null;
    if (advice) {
      log(`LumenTab says: ${advice}`);
      log(`STOPPED ITSELF after ${paidAt.length} payments.`);
      break;
    }
    price = body.price; // The bug: the API answers, but never with a price.
  }
  // Give LumenTab time to see the last payments.
  const result = await Promise.race([caught, sleep(20_000, false, { ref: false })]);
  if (!result) {
    log('Not caught. Check that the indexer is running and has caught up.');
    process.exitCode = 1;
  }
} finally {
  watching.abort();
  await lumentab.close();
  await api.close();
}
