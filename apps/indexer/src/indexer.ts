import type { Chain, EventPage } from './chain.js';
import { classifyTransaction, type Channel, type Payment } from './classify.js';
import type { Store } from './store.js';

const RPC_CONCURRENCY = 10;

async function mapConcurrent<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  await Promise.all(
    Array.from({ length: RPC_CONCURRENCY }, async () => {
      for (const [index, item] of queue) results[index] = await run(item);
    }),
  );
  return results;
}

/** Collects the channels behind a page's events, asking RPC about contracts we haven't seen. */
async function resolveChannels(page: EventPage, chain: Chain, store: Store) {
  const channels = new Map<string, Channel>();
  const unknown = new Set<string>();
  for (const events of page.transactions.values()) {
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
  for (const channel of await mapConcurrent([...unknown], (id) => chain.readChannel(id))) {
    if (channel) channels.set(channel.address, channel);
  }
  return channels;
}

/** Tags and saves one page of events. */
export async function indexPage(page: EventPage, chain: Chain, store: Store): Promise<Payment[]> {
  const channels = await resolveChannels(page, chain, store);
  const withTransfers = [...page.transactions].filter(([, events]) =>
    events.some((event) => event.kind === 'transfer'),
  );
  const payments = await mapConcurrent(withTransfers, async ([hash, events]) =>
    classifyTransaction(events, await chain.readTransaction(hash), channels),
  );
  const saved = payments.flat();
  await store.savePage(saved, [...channels.values()], page.cursor);
  return saved;
}
