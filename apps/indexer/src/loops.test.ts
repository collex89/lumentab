import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { Payment } from './classify.js';
import { AGENT, SELLER, startTestDatabase, type TestDatabase } from './testing/database.js';

let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
}, 30_000);

afterAll(() => database.stop());

beforeEach(async () => {
  await database.clear();
});

const START = Date.UTC(2026, 11, 20);
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();

const payment = (seconds: number, changes: Partial<Payment> = {}): Payment => ({
  eventId: `${String(seconds).padStart(8, '0')}-${changes.to ?? ''}-${changes.amount ?? ''}`,
  type: 'x402',
  sessionEvent: null,
  channel: null,
  payer: AGENT,
  from: AGENT,
  to: SELLER,
  amount: 100_000n,
  ledger: 1,
  paidAt: at(seconds),
  txHash: 'hash',
  feePayer: null,
  ...changes,
});

/** `count` payments, one every `gap` seconds. */
const repeat = (count: number, gap: number, from = 0, changes: Partial<Payment> = {}) =>
  Array.from({ length: count }, (_, index) => payment(from + index * gap, changes));

const loops = async () =>
  (
    await database.rows(`select started_at, last_paid_at, payments, spent::text,
      daily_cost::text from loops order by started_at`)
  ).map((loop) => ({
    from: (Number(loop.started_at) - START) / 1000,
    to: (Number(loop.last_paid_at) - START) / 1000,
    payments: loop.payments,
    spent: loop.spent,
    dailyCost: loop.daily_cost,
  }));

test('ten equal payments to one service in ten minutes are a loop', async () => {
  expect(await database.store.save(repeat(9, 10), [])).toEqual([]);
  expect(await loops()).toEqual([]);

  expect(await database.store.save([payment(90)], [])).toEqual([{ payer: AGENT, service: SELLER }]);
  // 0.01 USDC every 10 seconds is 86.40 USDC a day.
  expect(await loops()).toEqual([
    { from: 0, to: 90, payments: 10, spent: '1000000', dailyCost: '864000000' },
  ]);
});

test('payments spread over more than ten minutes are not a loop', async () => {
  await database.store.save(repeat(40, 67), []);
  expect(await loops()).toEqual([]);
});

test('a busy agent paying different amounts or services is not looping', async () => {
  await database.store.save(
    [
      ...Array.from({ length: 30 }, (_, i) => payment(i * 5, { amount: BigInt(1000 + i) })),
      ...repeat(9, 5, 0, { to: 'service-a' }),
      ...repeat(9, 5, 0, { to: 'service-b' }),
    ],
    [],
  );
  expect(await loops()).toEqual([]);
});

test('plain transfers are not agent payments, so they never make a loop', async () => {
  const recent = Date.now() - 60_000;
  await database.store.save(
    repeat(20, 1).map((plain, index) => ({
      ...plain,
      type: 'plain' as const,
      paidAt: new Date(recent + index).toISOString(),
    })),
    [],
  );
  expect(await database.rows('select 1 from payments')).toHaveLength(20);
  expect(await loops()).toEqual([]);
});

test('session deposits are not spending, so only withdrawals make a loop', async () => {
  const channel = { address: 'channel', funder: AGENT, recipient: SELLER };
  const session = { type: 'mpp_session', channel: 'channel' } as const;
  await database.store.save(repeat(12, 5, 0, { ...session, sessionEvent: 'open' }), [channel]);
  expect(await loops()).toEqual([]);
  await database.store.save(repeat(12, 5, 1, { ...session, sessionEvent: 'withdraw' }), [channel]);
  expect(await loops()).toMatchObject([{ payments: 12 }]);
});

test('a loop keeps growing until a pause longer than ten minutes, then a new one can start', async () => {
  await database.store.save(repeat(10, 10), []);
  await database.store.save([payment(690)], []); // Ten minutes after the last one: the same loop.
  await database.store.save(repeat(10, 10, 1291), []); // One second more: a new loop.
  expect(await loops()).toMatchObject([
    { from: 0, to: 690, payments: 11 },
    { from: 1291, to: 1381, payments: 10 },
  ]);
});

test('slow payments before the burst are left out of the loop', async () => {
  // The one at 2000 is within ten minutes of the burst, so it counts. The four before it don't.
  await database.store.save([...repeat(5, 500), ...repeat(10, 10, 2500)], []);
  expect(await loops()).toMatchObject([{ from: 2000, payments: 11 }]);
});

test('the 24-hour cost follows the current speed, not the average', async () => {
  await database.store.save([...repeat(20, 10), ...repeat(10, 60, 250)], []);
  expect(await loops()).toMatchObject([{ payments: 30, dailyCost: '144000000' }]);
});

test('payments in the same ledger do not break the estimate', async () => {
  const together = repeat(10, 1).map((each) => ({ ...each, paidAt: at(0) }));
  await database.store.save(together, []);
  expect(await loops()).toMatchObject([{ payments: 10, dailyCost: '15552000000' }]);
});

test('payments arriving out of order, or twice, give the same single loop', async () => {
  const payments = repeat(20, 10);
  await database.store.save(payments.slice(10), []);
  expect(await loops()).toMatchObject([{ from: 100, payments: 10 }]);

  await database.store.save(payments.slice(0, 10), []);
  const expected = [{ from: 0, to: 190, payments: 20, spent: '2000000', dailyCost: '864000000' }];
  expect(await loops()).toEqual(expected);

  expect(await database.store.save(payments, [])).toEqual([]);
  expect(await loops()).toEqual(expected);
});

test('a growing loop is reported once and keeps the time it was detected', async () => {
  await database.store.save(repeat(10, 10), []);
  const before = await database.rows('select detected_at from loops');
  expect(await database.store.save([payment(100)], [])).toEqual([]);
  expect(await database.rows('select detected_at from loops')).toEqual(before);
});

test('loops are found in payments saved before detection existed', async () => {
  await database.store.save(repeat(10, 10), []);
  await database.exec('truncate loops');
  expect(await database.store.findAllLoops()).toHaveLength(1);
  expect(await database.store.findAllLoops()).toHaveLength(0);
});
