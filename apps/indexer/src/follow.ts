import { setTimeout as sleep } from 'node:timers/promises';
import type { Chain } from './chain.js';
import { indexTransactions, WINDOW_LEDGERS } from './indexer.js';
import type { Store } from './store.js';

/** Ledgers close about every 5 seconds. Asking more often than that finds each one sooner. */
const POLL_MS = 2_000;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;

export interface FollowOptions {
  /** The first ledger to read. */
  next: number;
  signal: AbortSignal;
  /** Stop once caught up, and fail on the first error instead of trying again. */
  once?: boolean;
  /** Called each time every ledger so far has been read. */
  onCaughtUp?: () => void;
  log?: (message: string) => void;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const abortableSleep = (ms: number, signal: AbortSignal) =>
  sleep(ms, undefined, { signal }).catch(() => undefined);

/**
 * Indexes ledgers as they close, until told to stop. If the network or the database fails, it
 * tries again from the same ledger, waiting longer each time. That can't skip or repeat a payment,
 * because payments are keyed by event and saved together with the indexer's place.
 */
export async function follow(
  chain: Pick<Chain, 'ledgerRange' | 'readLedgers' | 'readTransaction' | 'readChannel'>,
  store: Store,
  {
    next,
    signal,
    once = false,
    onCaughtUp,
    log = console.log,
    wait = abortableSleep,
  }: FollowOptions,
): Promise<void> {
  let failures = 0;

  while (!signal.aborted) {
    try {
      const { oldest, latest } = await chain.ledgerRange();
      if (next < oldest) {
        log(`Ledgers ${next} to ${oldest - 1} are gone from RPC, so their payments are missing.`);
        next = oldest;
      }
      if (next <= latest) {
        const last = Math.min(next + WINDOW_LEDGERS - 1, latest);
        const transactions = await chain.readLedgers(next, last);
        const { payments, loops } = await indexTransactions(transactions, chain, store, last + 1);
        next = last + 1;
        if (payments.length > 0) {
          const counts = Object.groupBy(payments, ({ type }) => type);
          const summary = Object.entries(counts).map(([type, group]) => `${type} ${group.length}`);
          log(`ledger ${last}: ${summary.join(', ')}`);
        }
        for (const { payer, service } of loops) {
          log(`Loop detected: ${payer} keeps paying ${service}`);
        }
      }
      if (failures > 0) log(`Working again after ${failures} failed attempts.`);
      failures = 0;
      if (next <= latest) continue;
      onCaughtUp?.();
      if (once) return;
    } catch (error) {
      if (once) throw error;
      const delay = Math.min(FIRST_RETRY_MS * 2 ** failures, MAX_RETRY_MS);
      failures++;
      const reason = error instanceof Error ? error.message : String(error);
      log(`Failed at ledger ${next}: ${reason}. Trying again in ${delay / 1000}s.`);
      await wait(delay, signal);
      continue;
    }
    await wait(POLL_MS, signal);
  }
}
