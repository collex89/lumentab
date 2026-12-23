import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { Transactions } from '../chain.js';
import type { Channel, Payment } from '../classify.js';
import { indexTransactions, type ChainReader } from '../indexer.js';
import { Store } from '../store.js';
import { channels, demoPayments, loadTransaction } from './fixtures.js';

export { AGENT, demoPayments, SELLER } from './fixtures.js';

/** The demo transactions, answered from saved copies instead of RPC. */
export const demoTransactions: Transactions = new Map(
  demoPayments.map(({ hash }) => [hash, loadTransaction(hash).events]),
);
export const demoChain = {
  readTransaction: async (hash: string) => loadTransaction(hash).shape,
  readChannel: async (address: string): Promise<Channel | null> => channels.get(address) ?? null,
} satisfies ChainReader;

/** Real Postgres, compiled to WebAssembly and reached over a socket like any other server. */
export async function startTestDatabase() {
  const database = new PGlite();
  const server = new PGLiteSocketServer({ db: database, port: 0, maxConnections: 10 });
  await server.start();
  const url = `postgres://postgres@${server.getServerConn()}/postgres?sslmode=disable`;
  const store = new Store(url);
  await store.migrate();
  return {
    url,
    store,
    exec: (sql: string) => database.exec(sql),
    rows: async (sql: string) => (await database.query<Record<string, unknown>>(sql)).rows,
    clear: () =>
      database.exec('truncate payments, channels, indexer_progress, loops, watches, alerts'),
    indexDemoPayments: () => indexTransactions(demoTransactions, demoChain, store),
    savePayments: (payments: Payment[]) => store.save(payments, []),
    stop: async () => {
      await store.close();
      await server.stop();
      await database.close();
    },
  };
}

export type TestDatabase = Awaited<ReturnType<typeof startTestDatabase>>;
