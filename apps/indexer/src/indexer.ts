import type { Chain, Transactions } from './chain.js';
import { classifyTransaction, needsTransaction, type Channel, type Payment } from './classify.js';
import type { DetectedLoop } from './loops.js';
import type { Store } from './store.js';

/** Ledgers to read at a time. Bigger windows can take RPC past its time limit. */
export const WINDOW_LEDGERS = 400;

/** What tagging needs from the network. */
export type ChainReader = Pick<Chain, 'readTransaction' | 'readChannel'>;

/** Collects the channels behind the events, asking RPC about contracts we haven't seen. */
async function resolveChannels(transactions: Transactions, chain: ChainReader, store: Store) {
  const channels = new Map<string, Channel>();
  const unknown = new Set<string>();
  for (const events of transactions.values()) {
    // Without a USDC transfer beside it, a channel event isn't a USDC payment.
    if (!events.some((event) => event.kind === 'transfer')) continue;
    for (const event of events) {
      if (event.kind === 'withdraw' || event.kind === 'refund' || event.kind === 'open') {
        unknown.add(event.contract);
      }
    }
  }
  for (const channel of await store.findChannels([...unknown])) {
    channels.set(channel.address, channel);
    unknown.delete(channel.address);
  }
  for (const channel of await Promise.all([...unknown].map((id) => chain.readChannel(id)))) {
    if (channel) channels.set(channel.address, channel);
  }
  return channels;
}

/** Tags and saves payments, along with the live indexer's next ledger if one is given. */
export async function indexTransactions(
  transactions: Transactions,
  chain: ChainReader,
  store: Store,
  nextLedger?: number,
): Promise<{ payments: Payment[]; loops: DetectedLoop[] }> {
  const channels = await resolveChannels(transactions, chain, store);
  const tagged = await Promise.all(
    [...transactions].map(async ([hash, events]) => {
      const shape = needsTransaction(events) ? await chain.readTransaction(hash) : null;
      return classifyTransaction(events, shape, channels);
    }),
  );
  const payments = tagged.flat();
  const loops = await store.save(payments, [...channels.values()], nextLedger);
  return { payments, loops };
}
