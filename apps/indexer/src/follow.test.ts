import { createServer, connect, type AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { follow, type FollowOptions } from './follow.js';
import { Store } from './store.js';
import {
  demoChain,
  demoPayments,
  demoTransactions,
  startTestDatabase,
  type TestDatabase,
} from './testing/database.js';

let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
}, 30_000);

afterAll(() => database.stop());

beforeEach(async () => {
  await database.clear();
});

const hashes = demoPayments.map(({ hash }) => hash);
const FIRST = 100;

/** A network with one demo transaction in each ledger from FIRST. */
function fakeChain({ oldest = 1, latest = FIRST + hashes.length - 1 } = {}) {
  const reads: number[] = [];
  return {
    ...demoChain,
    reads,
    ledgerRange: async () => ({ oldest, latest }),
    readLedgers: async (first: number, last: number) => {
      reads.push(first);
      return new Map(
        hashes.slice(Math.max(0, first - FIRST), last - FIRST + 1).map((hash) => {
          return [hash, demoTransactions.get(hash)!] as const;
        }),
      );
    },
  };
}

/** Follows until it first catches up and waits for a new ledger. Returns its waits and its log. */
async function run(
  chain: Parameters<typeof follow>[0],
  store = database.store,
  options: Partial<FollowOptions> = {},
) {
  const stop = new AbortController();
  const waits: number[] = [];
  const logs: string[] = [];
  await follow(chain, store, {
    next: FIRST,
    signal: stop.signal,
    log: (message) => logs.push(message),
    wait: async (ms) => {
      waits.push(ms);
      if (!logs.at(-1)?.startsWith('Failed')) stop.abort();
    },
    ...options,
  });
  return { waits, logs };
}

const payments = () => database.rows('select * from payments order by event_id');

async function expected() {
  await run(fakeChain());
  const rows = await payments();
  expect(rows.length).toBeGreaterThan(0);
  await database.clear();
  return rows;
}

test('an outage is waited out, and no payment is missed or counted twice', async () => {
  const all = await expected();
  const chain = fakeChain();
  let outage = 8;
  const { waits, logs } = await run({
    ...chain,
    ledgerRange: async () => {
      if (outage-- > 0) throw new Error('fetch failed');
      return chain.ledgerRange();
    },
  });

  expect(waits.slice(0, 8)).toEqual([1, 2, 4, 8, 16, 30, 30, 30].map((s) => s * 1000));
  expect(logs[0]).toBe('Failed at ledger 100: fetch failed. Trying again in 1s.');
  expect(logs).toContain('Working again after 8 failed attempts.');
  expect(await payments()).toEqual(all);
});

test('a failure halfway through a window reads that window again', async () => {
  const all = await expected();
  const chain = fakeChain();
  let calls = 0;
  await run({
    ...chain,
    readTransaction: async (hash) => {
      if (++calls === 2) throw new Error('fetch failed');
      return demoChain.readTransaction(hash);
    },
  });
  expect(chain.reads).toEqual([FIRST, FIRST]);
  expect(await payments()).toEqual(all);
});

test('losing the database connection during a save does not end the indexer', async () => {
  const all = await expected();
  let cuts = 0;
  const proxy = createServer((client) => {
    const { port, hostname } = new URL(database.url);
    const server = connect(Number(port), hostname);
    client.on('error', () => undefined);
    server.on('error', () => undefined);
    client.on('close', () => server.destroy());
    server.on('close', () => client.destroy());
    client.on('data', (data) => {
      if (cuts === 0 && data.includes('insert into payments')) {
        cuts++;
        client.destroy();
      } else {
        server.write(data);
      }
    });
    server.pipe(client);
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const url = new URL(database.url);
  url.host = `127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  const store = new Store(url.href);
  try {
    const { logs } = await run(fakeChain(), store);
    expect(cuts).toBe(1);
    expect(logs[0]).toMatch(/^Failed at ledger 100: Connection terminated/);
    expect(await payments()).toEqual(all);
    expect(await store.readNextLedger()).toBe(FIRST + hashes.length);
  } finally {
    await store.close();
    proxy.close();
  }
});

test('after an outage longer than RPC keeps, it says what is missing and carries on', async () => {
  const chain = fakeChain({ oldest: FIRST + 2 });
  const { logs } = await run(chain);
  expect(logs[0]).toBe('Ledgers 100 to 101 are gone from RPC, so their payments are missing.');
  expect(chain.reads).toEqual([FIRST + 2]);
});

test('--once stops when caught up, and fails instead of trying again', async () => {
  const chain = fakeChain();
  expect((await run(chain, database.store, { once: true })).waits).toEqual([]);
  const broken = {
    ...chain,
    ledgerRange: async () => {
      throw new Error('fetch failed');
    },
  };
  await expect(run(broken, database.store, { once: true })).rejects.toThrow('fetch failed');
});
