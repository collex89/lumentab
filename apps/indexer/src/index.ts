import { setTimeout as sleep } from 'node:timers/promises';
import { Chain } from './chain.js';
import { requireEnv } from './env.js';
import { indexTransactions, WINDOW_LEDGERS } from './indexer.js';
import { Store } from './store.js';

/** Ledgers close about every 5 seconds. Asking more often than that finds each one sooner. */
const POLL_MS = 2_000;
/** About a day of ledgers. Only used the first time, before there is saved progress. */
const lookback = Number(process.env.INDEXER_LOOKBACK_LEDGERS || 17_280);
/** `--once` stops when the indexer has caught up instead of waiting for new ledgers. */
const once = process.argv.includes('--once');

const chain = new Chain(requireEnv('STELLAR_RPC_URL'), requireEnv('USDC_CONTRACT'));
const store = new Store(requireEnv('DATABASE_URL'));

const stop = new AbortController();
process.once('SIGINT', () => stop.abort());
process.once('SIGTERM', () => stop.abort());

try {
  await store.migrate();
  await store.findAllLoops();
  let next = (await store.readNextLedger()) ?? (await chain.startLedger(lookback));
  const behind = Math.max(0, (await chain.latestLedger()) - next + 1);
  console.log(`Starting at ledger ${next}, ${behind} behind the network.`);

  while (!stop.signal.aborted) {
    const latest = await chain.latestLedger();
    if (next > latest) {
      if (once) break;
      await sleep(POLL_MS, undefined, { signal: stop.signal }).catch(() => undefined);
      continue;
    }
    const last = Math.min(next + WINDOW_LEDGERS - 1, latest);
    const transactions = await chain.readLedgers(next, last);
    const { payments, loops } = await indexTransactions(transactions, chain, store, last + 1);
    next = last + 1;
    if (payments.length > 0) {
      const counts = Object.groupBy(payments, ({ type }) => type);
      const summary = Object.entries(counts).map(([type, group]) => `${type} ${group.length}`);
      console.log(`ledger ${last}: ${summary.join(', ')}`);
    }
    for (const { payer, service } of loops) {
      console.log(`Loop detected: ${payer} keeps paying ${service}`);
    }
  }
} finally {
  await store.close();
}
