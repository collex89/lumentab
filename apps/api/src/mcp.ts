import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { INVALID_ADDRESS, isAddress } from './address.js';
import type { Database } from './database.js';
import type { Loop } from './types.js';

const RECENT_PAYMENTS = 10;

const input = z.object({
  address: z
    .string()
    .refine(isAddress, INVALID_ADDRESS)
    .describe('The Stellar testnet address that pays, starting with G or C. Usually your own.'),
});

const loopSchema = z.object({
  service: z.string().describe('The address being paid'),
  amount: z.string().describe('USDC per payment'),
  payments: z.number(),
  spent: z.string().describe('USDC spent in this loop so far'),
  dailyCost: z.string().describe('USDC that 24 hours would cost at the current speed'),
  startedAt: z.string(),
  lastPaidAt: z.string(),
  isRunning: z.boolean(),
});

const spendingCheck = z.object({
  isLooping: z.boolean(),
  advice: z.string(),
  loops: z.array(loopSchema).describe('The loops running now'),
});

function checkSpending(loops: Loop[]): z.infer<typeof spendingCheck> {
  const running = loops.filter(({ isRunning }) => isRunning);
  if (running.length === 0) {
    return { isLooping: false, advice: 'No loop found. Nothing to do.', loops: [] };
  }
  const costs = running.map(
    ({ service, amount, payments, spent, dailyCost }) =>
      `You have paid ${service} ${amount} USDC ${payments} times, ${spent} USDC in total. ` +
      `At this speed, 24 hours will cost ${dailyCost} USDC.`,
  );
  return {
    isLooping: true,
    advice:
      `${costs.join(' ')} Stop these payments now, unless you repeat them on purpose. ` +
      'Tell the person you work for what you were trying to do.',
    loops: running,
  };
}

const asResult = (value: Record<string, unknown>) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  structuredContent: value,
});

const readOnly = { readOnlyHint: true, openWorldHint: false };

function buildServer(database: Database) {
  const server = new McpServer(
    { name: 'lumentab', version: '0.1.0' },
    {
      instructions:
        'LumenTab tracks what AI agents pay for on Stellar testnet, over x402 and MPP. If you ' +
        'make payments, call check_spending with your own address every few payments, and stop ' +
        'if it says you are looping.',
    },
  );

  server.registerTool(
    'check_spending',
    {
      title: 'Check for a payment loop',
      description:
        'Tells you whether an agent is stuck paying the same amount to the same service over and ' +
        'over, what that has cost and what it will cost over 24 hours. Call it with your own ' +
        'address while you make payments. New payments show up within a few seconds.',
      inputSchema: input,
      outputSchema: spendingCheck,
      annotations: readOnly,
    },
    async ({ address }) => asResult(checkSpending(await database.readLoops(address))),
  );

  server.registerTool(
    'get_statement',
    {
      title: 'Get an agent statement',
      description:
        'Shows what an agent paid on Stellar testnet: totals by day, service and protocol, the ' +
        `loops it got stuck in, and its ${RECENT_PAYMENTS} newest payments. Amounts are USDC.`,
      inputSchema: input,
      annotations: readOnly,
    },
    async ({ address }) => {
      const { nextBefore, ...statement } = await database.readStatement(address, RECENT_PAYMENTS);
      return asResult({ ...statement, hasOlderPayments: nextBefore !== null });
    },
  );

  return server;
}

/** Answers MCP over HTTP. Each request gets its own server, so there are no sessions to keep. */
export const buildMcpHandler = (database: Database) =>
  toNodeHandler(createMcpHandler(() => buildServer(database)));
