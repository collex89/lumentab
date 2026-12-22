import { AGENT, SELLER, startTestDatabase, type TestDatabase } from '@lumentab/indexer/testing';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { buildApp } from './app.js';
import { Database } from './database.js';
import type { PaymentPage, Statement } from './types.js';

let testDatabase: TestDatabase;
let database: Database;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  testDatabase = await startTestDatabase();
  database = new Database(testDatabase.url);
  app = buildApp({ database });
}, 30_000);

afterAll(async () => {
  await app.close();
  await database.close();
  await testDatabase.stop();
});

beforeEach(async () => {
  await testDatabase.clear();
});

const readStatement = async (address = AGENT) =>
  (await app.inject(`/agents/${address}/statement`)).json<Statement>();

/** Saves x402 payments from the agent, one a second, so their order is known. */
const saveMany = (count: number, paidAt: (index: number) => Date) =>
  testDatabase.savePayments(
    Array.from({ length: count }, (_, index) => ({
      eventId: String(index).padStart(10, '0'),
      type: 'x402' as const,
      sessionEvent: null,
      channel: null,
      payer: AGENT,
      from: AGENT,
      to: SELLER,
      amount: 7200n,
      ledger: index,
      paidAt: paidAt(index).toISOString(),
      txHash: `hash-${index}`,
      feePayer: null,
    })),
  );

test('GET /health reports ok', async () => {
  const response = await app.inject('/health');
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});

test('the statement of the demo agent matches what it really paid', async () => {
  await testDatabase.indexDemoPayments();
  const statement = await readStatement();

  // Opening the session and refunding what was left are not spending; the withdrawal is.
  expect(statement.total).toEqual({ amount: '0.58', payments: 5 });
  expect(statement.byService).toEqual([
    expect.objectContaining({ address: SELLER, amount: '0.58', payments: 5 }),
  ]);
  expect(statement.byTag.map(({ protocol, certainty }) => `${certainty} ${protocol}`)).toEqual([
    'confirmed x402',
    'confirmed mpp_session',
    'likely mpp_charge',
  ]);
  expect(statement.payments).toHaveLength(5);
  expect(statement.nextBefore).toBeNull();
});

test('totals by day, service and tag all add up to the same total', async () => {
  await testDatabase.indexDemoPayments();
  const { total, byDay, byService, byTag } = await readStatement();
  for (const parts of [byDay, byService, byTag]) {
    const units = parts.reduce((sum, { amount }) => sum + Math.round(Number(amount) * 1e7), 0);
    expect(units).toBe(Number(total.amount) * 1e7);
    expect(parts.reduce((sum, { payments }) => sum + payments, 0)).toBe(total.payments);
  }
});

test('payments are grouped by UTC day', async () => {
  const times = [new Date('2026-12-20T23:59:59Z'), new Date('2026-12-21T00:00:00Z')];
  await saveMany(2, (index) => times[index]!);
  const { byDay } = await readStatement();
  expect(byDay.map(({ day, amount }) => [day, amount])).toEqual([
    ['2026-12-20', '0.00072'],
    ['2026-12-21', '0.00072'],
  ]);
});

test('payments come newest first, and paging neither skips nor repeats any', async () => {
  // Several payments share each second, as they do when they land in the same ledger.
  await saveMany(120, (index) => new Date(Date.UTC(2026, 11, 20, 0, 0, Math.floor(index / 7))));
  const ids: string[] = [];
  let page: PaymentPage = await readStatement();
  ids.push(...page.payments.map(({ id }) => id));
  while (page.nextBefore) {
    const response = await app.inject(`/agents/${AGENT}/payments?before=${page.nextBefore}`);
    page = response.json<PaymentPage>();
    ids.push(...page.payments.map(({ id }) => id));
  }
  expect(ids).toHaveLength(120);
  expect(ids).toEqual([...new Set(ids)].sort().reverse());
});

test('a loop is on the statement, running only while it is still paying', async () => {
  const now = Date.now();
  await saveMany(10, (index) => new Date(now - (10 - index) * 6_000));
  const [running] = (await readStatement()).loops;
  expect(running).toMatchObject({
    service: SELLER,
    amount: '0.00072',
    payments: 10,
    spent: '0.0072',
    dailyCost: '10.368',
    isRunning: true,
  });

  await testDatabase.clear();
  await saveMany(10, (index) => new Date(now - 3_600_000 + index * 6_000));
  expect((await readStatement()).loops).toMatchObject([{ payments: 10, isRunning: false }]);
});

test('the CSV holds every payment, not just the first page', async () => {
  await saveMany(60, (index) => new Date(Date.UTC(2026, 11, 20, 0, 0, index)));
  const response = await app.inject(`/agents/${AGENT}/statement.csv`);
  expect(response.headers['content-type']).toContain('text/csv');
  expect(response.headers['content-disposition']).toContain(`lumentab-${AGENT}.csv`);
  const lines = response.body.trimEnd().split('\r\n');
  expect(lines).toHaveLength(61);
  expect(lines[0]).toBe(
    'paid_at,amount_usdc,protocol,certainty,service_address,session_channel,transaction_hash',
  );
  expect(lines[1]).toBe(`2026-12-20T00:00:59.000Z,0.00072,x402,confirmed,${SELLER},,hash-59`);
});

test('an address that has paid nothing gets an empty statement', async () => {
  await testDatabase.indexDemoPayments();
  const statement = await readStatement(SELLER);
  expect(statement).toMatchObject({
    total: { amount: '0', payments: 0 },
    firstPaidAt: null,
    loops: [],
    byDay: [],
    byService: [],
    payments: [],
  });
  expect(statement.coverage).not.toBeNull();
});

test('a mistyped address is refused, not reported as empty', async () => {
  const typo = `${AGENT.slice(0, -1)}A`;
  for (const path of ['statement', 'statement.csv', 'payments']) {
    const response = await app.inject(`/agents/${typo}/${path}`);
    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: string }>().error).toContain('not a valid Stellar address');
  }
});

test('a database failure does not leak its details', async () => {
  const unreachable = new Database('postgres://user:hunter2@127.0.0.1:1/none');
  const response = await buildApp({ database: unreachable }).inject(`/agents/${AGENT}/statement`);
  expect(response.statusCode).toBe(500);
  expect(response.body).not.toMatch(/hunter2|127\.0\.0\.1|ECONNREFUSED/);
  await unreachable.close();
});
