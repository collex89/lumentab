import { rpc, scValToNative } from '@stellar/stellar-sdk';
import type { Channel } from './classify.js';
import { decodeEvent, eventFilters, type IndexedEvent } from './events.js';
import { parseTransaction, type TransactionShape } from './transaction.js';

/** The most events RPC returns at once. */
const EVENT_LIMIT = 10_000;
/** RPC error for a query that would take the server too long. */
const TOO_EXPENSIVE = -32001;
const MAX_ATTEMPTS = 4;
const MAX_CONCURRENT_REQUESTS = 40;

/** Indexed events grouped by transaction hash, in ledger order. */
export type Transactions = Map<string, IndexedEvent[]>;

const errorCode = (error: unknown) => (error as { code?: unknown } | null)?.code;

let activeRequests = 0;
const waiting: (() => void)[] = [];

/** Runs an RPC request once there is room for it, so callers can start as many as they like. */
async function withLimit<T>(run: () => Promise<T>): Promise<T> {
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    // Whoever finishes next hands its slot over, so the count doesn't change.
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    activeRequests++;
  }
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else activeRequests--;
  }
}

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withLimit(run);
    } catch (error) {
      if (attempt === MAX_ATTEMPTS || errorCode(error) === TOO_EXPENSIVE) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

export function groupByTransaction(events: rpc.Api.EventResponse[]): Transactions {
  const transactions: Transactions = new Map();
  for (const raw of events) {
    const event = decodeEvent(raw);
    if (!event) continue;
    const group = transactions.get(event.txHash);
    if (group) group.push(event);
    else transactions.set(event.txHash, [event]);
  }
  return transactions;
}

/**
 * Reads every event in ledgers `first` to `last`. Where there are too many for one response, or
 * the server says the query is too expensive, it reads the two halves instead.
 */
export async function readRange(
  first: number,
  last: number,
  read: (first: number, last: number) => Promise<rpc.Api.EventResponse[]>,
): Promise<rpc.Api.EventResponse[]> {
  try {
    const events = await read(first, last);
    if (events.length < EVENT_LIMIT) return events;
  } catch (error) {
    if (errorCode(error) !== TOO_EXPENSIVE || first === last) throw error;
  }
  if (first === last) throw new Error(`Ledger ${first} has more events than RPC can return`);
  const middle = Math.floor((first + last) / 2);
  return [...(await readRange(first, middle, read)), ...(await readRange(middle + 1, last, read))];
}

/** Reads payments and channels from Stellar RPC. */
export class Chain {
  readonly #server: rpc.Server;
  readonly #filters: rpc.Api.EventFilter[];

  constructor(rpcUrl: string, usdcContract: string) {
    this.#server = new rpc.Server(rpcUrl);
    this.#filters = eventFilters(usdcContract);
  }

  /** The ledgers RPC can answer for. It drops the oldest as new ones close, so that end has a margin. */
  async ledgerRange(): Promise<{ oldest: number; latest: number }> {
    const { latestLedger, oldestLedger } = await withRetry(() => this.#server.getHealth());
    return { oldest: oldestLedger + 1, latest: latestLedger };
  }

  /** The ledger to start from: `lookback` ledgers ago, or the oldest one RPC still has. */
  async startLedger(lookback: number): Promise<number> {
    const { oldest, latest } = await this.ledgerRange();
    return Math.max(latest - lookback, oldest);
  }

  async readLedgers(first: number, last: number): Promise<Transactions> {
    const events = await readRange(first, last, async (from, to) => {
      const response = await withRetry(() =>
        this.#server.getEvents({
          startLedger: from,
          endLedger: to + 1, // Exclusive.
          filters: this.#filters,
          limit: EVENT_LIMIT,
        }),
      );
      return response.events;
    });
    return groupByTransaction(events);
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
      this.#server.getContractInstance(address).catch((error: unknown) => {
        if (errorCode(error) === 404) return null; // Archived or deleted since it emitted the event.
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
