import { setTimeout as sleep } from 'node:timers/promises';
import { Chain } from './chain.js';
import { indexPage } from './indexer.js';
import { Store } from './store.js';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
  return value;
}

const POLL_MS = 5_000;
/** About a day of ledgers. Only used the first time, before there is a saved cursor. */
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
  const saved = await store.readCursor();
  let from = saved ? { cursor: saved } : { startLedger: await chain.startLedger(lookback) };

  while (!stop.signal.aborted) {
    const page = await chain.readEvents(from);
    const payments = await indexPage(page, chain, store);
    from = { cursor: page.cursor };
    if (payments.length > 0) {
      const counts = Object.groupBy(payments, ({ type }) => type);
      const summary = Object.entries(counts).map(([type, group]) => `${type} ${group.length}`);
      console.log(`ledger ${page.ledger}: ${summary.join(', ')}`);
    }
    if (page.caughtUp) {
      if (once) break;
      await sleep(POLL_MS, undefined, { signal: stop.signal }).catch(() => undefined);
    }
  }
} finally {
  await store.close();
}
