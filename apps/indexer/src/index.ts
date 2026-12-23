import { Chain } from './chain.js';
import { requireEnv } from './env.js';
import { follow } from './follow.js';
import { Store } from './store.js';

/** About a day of ledgers. Only used the first time, before there is saved progress. */
const lookback = Number(process.env.INDEXER_LOOKBACK_LEDGERS || 17_280);
/** `--once` stops when the indexer has caught up instead of waiting for new ledgers. */
const once = process.argv.includes('--once');

const chain = new Chain(requireEnv('STELLAR_RPC_URL'), requireEnv('USDC_CONTRACT'));
const store = new Store(requireEnv('DATABASE_URL'));

const stop = new AbortController();
process.once('SIGINT', () => stop.abort());
process.once('SIGTERM', () => stop.abort());

// A failure while starting ends the process, so a wrong setting shows up at once.
try {
  await store.migrate();
  await store.findAllLoops();
  const next = (await store.readNextLedger()) ?? (await chain.startLedger(lookback));
  const { latest } = await chain.ledgerRange();
  console.log(`Starting at ledger ${next}, ${Math.max(0, latest - next + 1)} behind the network.`);
  await follow(chain, store, { next, once, signal: stop.signal });
} finally {
  await store.close();
}
