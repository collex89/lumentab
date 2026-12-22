import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Payment } from './classify.js';
import { indexTransactions, type ChainReader } from './indexer.js';
import type { Store } from './store.js';
import {
  AGENT,
  demoChain,
  demoTransactions as transactions,
  SELLER,
  startTestDatabase,
  type TestDatabase,
} from './testing/database.js';

let database: TestDatabase;
let store: Store;

beforeAll(async () => {
  database = await startTestDatabase();
  store = database.store;
}, 30_000);

afterAll(() => database.stop());

beforeEach(async () => {
  await database.clear();
});

const chain = {
  readTransaction: demoChain.readTransaction,
  readChannel: vi.fn(demoChain.readChannel),
} satisfies ChainReader;

const rows = (sql: string) => database.rows(sql);

const plainPayment = (eventId: string, ageHours: number): Payment => ({
  eventId,
  type: 'plain',
  sessionEvent: null,
  channel: null,
  payer: AGENT,
  from: AGENT,
  to: SELLER,
  amount: 170141183460469231731687303715884105727n,
  ledger: 1,
  paidAt: new Date(Date.now() - ageHours * 3_600_000).toISOString(),
  txHash: 'hash',
  feePayer: null,
});

test('indexes every demo payment, and the agent spent what the seller received', async () => {
  await indexTransactions(transactions, chain, store, 100);
  expect(await rows('select type, count(*)::int as n from payments group by 1 order by 1')).toEqual(
    [
      { type: 'likely_mpp_charge', n: 2 },
      { type: 'mpp_session', n: 3 },
      { type: 'x402', n: 2 },
    ],
  );
  const [spent] = await rows(
    `select sum(amount)::int as units from payments
     where payer = '${AGENT}' and coalesce(session_event, 'withdraw') = 'withdraw'`,
  );
  expect(spent).toEqual({ units: 5_800_000 });
  expect(await store.readNextLedger()).toBe(100);
});

test('indexing the same payments twice changes nothing', async () => {
  await indexTransactions(transactions, chain, store, 100);
  const before = await rows('select * from payments order by event_id');
  await indexTransactions(transactions, chain, store, 100);
  expect(await rows('select * from payments order by event_id')).toEqual(before);
});

test('a channel is read from RPC once, then from the database', async () => {
  await indexTransactions(transactions, chain, store);
  chain.readChannel.mockClear();
  await indexTransactions(transactions, chain, store);
  expect(chain.readChannel).not.toHaveBeenCalled();
});

test('a backfill does not move the live indexer', async () => {
  await store.save([], [], 50);
  await indexTransactions(transactions, chain, store);
  expect(await store.readNextLedger()).toBe(50);
});

test('a failed save keeps neither the payments nor the progress', async () => {
  await store.save([], [], 50);
  const good = plainPayment('good', 0);
  const bad: Payment = { ...good, eventId: 'bad', type: 'mpp_session' };
  await expect(store.save([good, bad], [], 60)).rejects.toThrow('check constraint');
  expect(await rows('select * from payments')).toEqual([]);
  expect(await store.readNextLedger()).toBe(50);
});

test('plain transfers are kept for a day, and amounts keep full precision', async () => {
  await store.save([plainPayment('new', 1), plainPayment('old', 25)], []);
  expect(await rows('select event_id, amount::text from payments')).toEqual([
    { event_id: 'new', amount: '170141183460469231731687303715884105727' },
  ]);
  await database.exec(`update payments set paid_at = now() - interval '25 hours'`);
  await store.save([], [], 1);
  expect(await rows('select * from payments')).toEqual([]);
});
