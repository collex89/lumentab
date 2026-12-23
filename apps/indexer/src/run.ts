import { Chain } from './chain.js';
import { requireEnv } from './env.js';
import { follow } from './follow.js';
import { Store } from './store.js';

/** Runs the live indexer and its alerts until the process is told to stop. */
export async function runIndexer({ once = false } = {}): Promise<void> {
  // About a day of ledgers. Only used the first time, before there is saved progress.
  const lookback = Number(process.env.INDEXER_LOOKBACK_LEDGERS || 17_280);
  const chain = new Chain(requireEnv('STELLAR_RPC_URL'), requireEnv('USDC_CONTRACT'));
  const store = new Store(requireEnv('DATABASE_URL'));

  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());

  // Alerts are sent beside the indexing, so a slow webhook never delays catching the next loop.
  let sending: Promise<void> | null = null;
  function sendAlerts() {
    sending ??= store
      .sendAlerts({
        webUrl: process.env.WEB_URL || undefined,
        allowLocal: process.env.ALLOW_LOCAL_WEBHOOKS === 'true',
      })
      .catch((error: unknown) => console.error('Alerts failed, will try again:', String(error)))
      .finally(() => (sending = null));
  }

  // A failure while starting ends the process, so a wrong setting shows up at once.
  try {
    await store.migrate();
    await store.findAllLoops();
    const next = (await store.readNextLedger()) ?? (await chain.startLedger(lookback));
    const { latest } = await chain.ledgerRange();
    console.log(
      `Starting at ledger ${next}, ${Math.max(0, latest - next + 1)} behind the network.`,
    );
    await follow(chain, store, { next, once, signal: stop.signal, onCaughtUp: sendAlerts });
  } finally {
    await sending;
    await store.close();
  }
}
