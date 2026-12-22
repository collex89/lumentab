import { describe, expect, test } from 'vitest';
import { classifyTransaction, needsTransaction } from './classify.js';
import {
  AGENT,
  channels,
  demoPayments,
  loadTransaction,
  SELLER,
  type DemoPayment,
} from './testing/fixtures.js';

const find = (type: DemoPayment['type'], event?: DemoPayment['event']) =>
  loadTransaction(
    demoPayments.find((payment) => payment.type === type && payment.event === event)!.hash,
  );

describe('real demo payments', () => {
  const expectedTag = {
    x402: 'x402',
    mpp_charge: 'likely_mpp_charge',
    mpp_session: 'mpp_session',
  } as const;

  test.each(demoPayments)('$type $event $amount USDC ($hash)', (demo) => {
    const { events, shape } = loadTransaction(demo.hash);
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
    const { events, shape } = loadTransaction(hash);
    const types = classifyTransaction(events, shape, channels).map(({ type }) => type);
    expect(types.length).toBeGreaterThan(0);
    expect(new Set(types)).toEqual(new Set(['plain']));
  });
});

describe('edge cases', () => {
  const tag = ({ events, shape }: ReturnType<typeof loadTransaction>, known = channels) =>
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

  test('only transfers up to 1 USDC are tagged as MPP charges', () => {
    const { events, shape } = find('mpp_charge');
    const withAmount = (amount: bigint) => events.map((event) => ({ ...event, amount }));
    expect(tag({ events: withAmount(10_000_000n), shape })).toBe('likely_mpp_charge');
    expect(tag({ events: withAmount(10_000_001n), shape })).toBe('plain');
  });

  test('only a lone transfer needs its transaction looked up', () => {
    expect(needsTransaction(find('x402').events)).toBe(true);
    expect(needsTransaction(find('mpp_charge').events)).toBe(true);
    expect(needsTransaction(find('mpp_session', 'open').events)).toBe(false);
    expect(needsTransaction(find('mpp_session', 'close').events)).toBe(false);
  });

  test('channel events from a contract that is not a channel are ignored', () => {
    expect(tag(find('mpp_session', 'open'), new Map())).toBe('plain');
    expect(tag(find('mpp_session', 'close'), new Map())).toBe('plain');
  });
});
