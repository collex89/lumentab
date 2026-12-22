import { rpc, scValToNative } from '@stellar/stellar-sdk';
import type { Channel } from './classify.js';
import { decodeEvent, eventFilters, type IndexedEvent } from './events.js';
import { parseTransaction, type TransactionShape } from './transaction.js';

const PAGE_SIZE = 1000;
const MAX_ATTEMPTS = 4;

export interface EventPage {
  /** Indexed events grouped by transaction hash, in ledger order. */
  transactions: Map<string, IndexedEvent[]>;
  /** Where the next page starts. */
  cursor: string;
  /** Ledger this page reached. */
  ledger: number;
  /** True once there is nothing newer to read. */
  caughtUp: boolean;
}

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt === MAX_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

/** Event IDs and cursors start with a number whose high 32 bits are the ledger. */
export const cursorLedger = (cursor: string) => Number(BigInt(cursor.split('-')[0]!) >> 32n);

/** Reads payments and channels from Stellar RPC. */
export class Chain {
  readonly #server: rpc.Server;
  readonly #filters: rpc.Api.EventFilter[];

  constructor(rpcUrl: string, usdcContract: string) {
    this.#server = new rpc.Server(rpcUrl);
    this.#filters = eventFilters(usdcContract);
  }

  /** The ledger to start from: `lookback` ledgers ago, or the oldest one RPC still has. */
  async startLedger(lookback: number): Promise<number> {
    const { latestLedger, oldestLedger } = await withRetry(() => this.#server.getHealth());
    return Math.max(latestLedger - lookback, oldestLedger + 1);
  }

  async readEvents(from: { cursor: string } | { startLedger: number }): Promise<EventPage> {
    const page = await withRetry(() =>
      this.#server.getEvents({ ...from, filters: this.#filters, limit: PAGE_SIZE }),
    );
    let { events, cursor } = page;
    if (events.length === PAGE_SIZE) {
      // The last transaction may continue on the next page, so leave it for then.
      const lastHash = events.at(-1)!.txHash;
      events = events.slice(
        0,
        events.findIndex((event) => event.txHash === lastHash),
      );
      if (events.length === 0) throw new Error(`Transaction ${lastHash} fills a whole page`);
      cursor = events.at(-1)!.id;
    }

    const transactions = new Map<string, IndexedEvent[]>();
    for (const raw of events) {
      const event = decodeEvent(raw);
      if (!event) continue;
      const group = transactions.get(event.txHash);
      if (group) group.push(event);
      else transactions.set(event.txHash, [event]);
    }
    const ledger = cursorLedger(cursor);
    return { transactions, cursor, ledger, caughtUp: ledger >= page.latestLedger };
  }

  async readTransaction(hash: string): Promise<TransactionShape> {
    const envelope = await withRetry(async () => {
      const response = await this.#server._getTransaction(hash);
      if (!response.envelopeXdr) throw new Error(`RPC has no transaction ${hash}`);
      return response.envelopeXdr;
    });
    return parseTransaction(envelope);
  }

  /** Reads a channel's parties from its storage, or null if the contract isn't a channel. */
  async readChannel(address: string): Promise<Channel | null> {
    const instance = await withRetry(() =>
      this.#server.getContractInstance(address).catch((error: { code?: number }) => {
        if (error.code === 404) return null; // Archived or deleted since it emitted the event.
        throw error;
      }),
    );
    if (!instance) return null;
    const fields = new Map<string, unknown>();
    for (const { key, val } of instance.storage ?? []) {
      const name: unknown = scValToNative(key);
      if (Array.isArray(name) && name.length === 1) fields.set(String(name[0]), scValToNative(val));
    }
    const funder = fields.get('From');
    const recipient = fields.get('To');
    if (
      typeof funder !== 'string' ||
      typeof recipient !== 'string' ||
      !fields.has('CommitmentKey') ||
      !fields.has('RefundWaitingPeriod')
    ) {
      return null;
    }
    return { address, funder, recipient };
  }
}
