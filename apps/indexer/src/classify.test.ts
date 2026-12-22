import { readFileSync } from 'node:fs';
import { rpc } from '@stellar/stellar-sdk';
import { describe, expect, test } from 'vitest';
import { classifyTransaction, type Channel } from './classify.js';
import { decodeEvent } from './events.js';
import { parseTransaction } from './transaction.js';

interface DemoPayment {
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

const fixtures = readJson('../fixtures/transactions.json') as Record<
  string,
  { envelopeXdr: string; events: rpc.Api.RawEventResponse[] }
>;
const { payments: demoPayments } = readJson('../../../demo/hashes.json') as {
  payments: DemoPayment[];
};

const AGENT = demoPayments[0]!.from;
const SELLER = demoPayments[0]!.to;
const session = demoPayments.find((payment) => payment.channel)!;
const channels = new Map<string, Channel>([
  [session.channel!, { address: session.channel!, funder: AGENT, recipient: SELLER }],
]);

function load(hash: string) {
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

const find = (type: DemoPayment['type'], event?: DemoPayment['event']) =>
  load(demoPayments.find((payment) => payment.type === type && payment.event === event)!.hash);

describe('real demo payments', () => {
  const expectedTag = {
    x402: 'x402',
    mpp_charge: 'likely_mpp_charge',
    mpp_session: 'mpp_session',
  } as const;

  test.each(demoPayments)('$type $event $amount USDC ($hash)', (demo) => {
    const { events, shape } = load(demo.hash);
    const payment = classifyTransaction(events, shape, channels).find(({ to }) => to === demo.to);
    expect(payment).toMatchObject({
      type: expectedTag[demo.type],
      amount: BigInt(Math.round(Number(demo.amount) * 1e7)),
      from: demo.from,
      payer: AGENT,
      sessionEvent: demo.event ? { open: 'open', close: 'withdraw' }[demo.event] : null,
      channel: demo.channel ?? null,
    });
  });

  test('closing a session also records the refund, so it is not mistaken for spending', () => {
    const { events, shape } = find('mpp_session', 'close');
    const payments = classifyTransaction(events, shape, channels);
    expect(payments.map(({ sessionEvent, to }) => [sessionEvent, to])).toEqual([
      ['withdraw', SELLER],
      ['refund', AGENT],
    ]);
  });
});

describe('transfers that are not agent payments', () => {
  test.each([
    ['classic payment', '607fba6d71a6fd8cafdd1f9f72d57e5442ff562d6c11ccb75b8fc82b77e815f7'],
    ['DeFi contract call', 'a1830a29bd2e2de6014ccea41e2f4f5a3e6e02299339cb2210223f760bcfb4f2'],
  ])('%s is plain', (_name, hash) => {
    const { events, shape } = load(hash);
    const types = classifyTransaction(events, shape, channels).map(({ type }) => type);
    expect(types.length).toBeGreaterThan(0);
    expect(new Set(types)).toEqual(new Set(['plain']));
  });
});

describe('edge cases', () => {
  const tag = ({ events, shape }: ReturnType<typeof load>, known = channels) =>
    classifyTransaction(events, shape, known)[0]!.type;

  test('x402 through an unknown facilitator is only likely', () => {
    const { events, shape } = find('x402');
    expect(tag({ events, shape: { ...shape, feePayer: SELLER } })).toBe('likely_x402');
  });

  test('a sponsored transfer the payer did not sign is plain', () => {
    const { events, shape } = find('x402');
    const directTransfer = { ...shape.directTransfer!, signedAuthorizers: [] };
    expect(tag({ events, shape: { ...shape, directTransfer } })).toBe('plain');
  });

  test.each([
    ['has a memo', { hasMemo: true }],
    ['never expires', { expiresAt: null }],
    ['expires after more than 5 minutes', { expiresAt: 4_102_444_800 }],
    ['has its fee paid by someone else', { feePayer: SELLER }],
  ])('a direct transfer that %s is plain', (_name, change) => {
    const { events, shape } = find('mpp_charge');
    expect(tag({ events, shape: { ...shape, ...change } })).toBe('plain');
  });

  test('channel events from a contract that is not a channel are ignored', () => {
    expect(tag(find('mpp_session', 'open'), new Map())).toBe('plain');
    expect(tag(find('mpp_session', 'close'), new Map())).toBe('plain');
  });
});
