import { readFileSync } from 'node:fs';
import { rpc } from '@stellar/stellar-sdk';
import type { Channel } from '../classify.js';
import { decodeEvent } from '../events.js';
import { parseTransaction } from '../transaction.js';

export interface DemoPayment {
  type: 'x402' | 'mpp_charge' | 'mpp_session';
  event?: 'open' | 'close';
  channel?: string;
  hash: string;
  amount: string;
  from: string;
  to: string;
}

const readJson = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as unknown;

const fixtures = readJson('../../fixtures/transactions.json') as Record<
  string,
  { envelopeXdr: string; events: rpc.Api.RawEventResponse[] }
>;
export const { payments: demoPayments } = readJson('../../../../demo/hashes.json') as {
  payments: DemoPayment[];
};

export const AGENT = demoPayments[0]!.from;
export const SELLER = demoPayments[0]!.to;
const session = demoPayments.find((payment) => payment.channel)!;
export const channels = new Map<string, Channel>([
  [session.channel!, { address: session.channel!, funder: AGENT, recipient: SELLER }],
]);

/** Loads a saved copy of a real testnet transaction. */
export function loadTransaction(hash: string) {
  const fixture = fixtures[hash];
  if (!fixture) throw new Error(`No fixture for ${hash}. Run the capture-fixtures script.`);
  const { events } = rpc.parseRawEvents({
    events: fixture.events,
    cursor: '',
    latestLedger: 0,
    oldestLedger: 0,
    latestLedgerCloseTime: '',
    oldestLedgerCloseTime: '',
  });
  return {
    events: events.map(decodeEvent).filter((event) => event !== null),
    shape: parseTransaction(fixture.envelopeXdr),
  };
}
