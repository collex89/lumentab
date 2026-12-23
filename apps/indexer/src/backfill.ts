/**
 * Loads the last 7 days of payments, or whatever RPC still has of them. It is safe to run again,
 * and safe to run beside the live indexer: payments are keyed by event, and the live indexer's
 * place is left alone.
 */
import { Chain } from './chain.js';
import { requireEnv } from './env.js';
import { indexTransactions, WINDOW_LEDGERS } from './indexer.js';
import { Store } from './store.js';

/** 7 days at 5 seconds a ledger. */
const LOOKBACK_LEDGERS = 120_960;
const WORKERS = 8;

const chain = new Chain(requireEnv('STELLAR_RPC_URL'), requireEnv('USDC_CONTRACT'));
const store = new Store(requireEnv('DATABASE_URL'));

const start = await chain.startLedger(LOOKBACK_LEDGERS);
const { latest: end } = await chain.ledgerRange();
const totals: Record<string, number> = {};
let done = 0;

// Oldest first, because RPC is about to drop those ledgers.
function* windows() {
  for (let first = start; first <= end; first += WINDOW_LEDGERS) {
    yield [first, Math.min(first + WINDOW_LEDGERS - 1, end)] as const;
  }
}

const report = setInterval(() => {
  console.log(`${Math.floor((100 * done) / (end - start + 1))}% of ledgers ${start} to ${end}`);
}, 15_000);

try {
  await store.migrate();
  const queue = windows();
  const work = async () => {
    for (const [first, last] of queue) {
      const transactions = await chain.readLedgers(first, last);
      const { payments } = await indexTransactions(transactions, chain, store);
      for (const { type } of payments) {
        totals[type] = (totals[type] ?? 0) + 1;
      }
      done += last - first + 1;
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
  console.log(`Tagged every payment in ledgers ${start} to ${end}:`, totals);
} finally {
  clearInterval(report);
  await store.close();
}
