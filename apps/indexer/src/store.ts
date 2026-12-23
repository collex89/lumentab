import pg from 'pg';
import { ALERTS_SCHEMA, sendAlerts, type AlertOptions } from './alerts.js';
import type { Channel, Payment } from './classify.js';
import { LOOPS_SCHEMA, updateLoops, type DetectedLoop } from './loops.js';

const SCHEMA = `
  create table if not exists channels (
    address   text primary key,
    funder    text not null,
    recipient text not null
  );
  create table if not exists payments (
    event_id      text primary key,
    type          text not null check (
      type in ('x402', 'likely_x402', 'likely_mpp_charge', 'mpp_session', 'plain')
    ),
    session_event text check (session_event in ('open', 'withdraw', 'refund')),
    channel       text references channels (address),
    payer         text not null,
    from_address  text not null,
    to_address    text not null,
    amount        numeric(39, 0) not null,
    asset         text not null,
    ledger        integer not null,
    paid_at       timestamptz not null,
    tx_hash       text not null,
    fee_payer     text,
    check ((type = 'mpp_session') = (session_event is not null and channel is not null))
  );
  -- Databases created before fee_payer became optional.
  alter table payments alter column fee_payer drop not null;
  create index if not exists payments_payer_paid_at on payments (payer, paid_at desc);
  create index if not exists payments_type_paid_at on payments (type, paid_at desc);
  create index if not exists payments_tx_hash on payments (tx_hash);
  create table if not exists indexer_progress (
    id          boolean primary key default true check (id),
    next_ledger integer not null
  );
  drop table if exists indexer_state; -- Replaced by indexer_progress.
`;

/** Plain transfers are over 90% of the traffic, so only recent ones are worth their space. */
const PLAIN_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Saves payments to Postgres. Amounts are in USDC base units, 10,000,000 to one USDC. */
export class Store {
  readonly #pool: pg.Pool;

  constructor(connectionString: string) {
    this.#pool = new pg.Pool({
      connectionString,
      max: 6,
      // A connection can die silently, such as when the computer sleeps. Don't wait on it forever.
      connectionTimeoutMillis: 15_000,
      query_timeout: 60_000,
    });
    // Neon closes idle connections; the pool replaces them, so don't let that end the process.
    // The pool only listens while a connection is idle. In use, the failed query reports the error.
    this.#pool.on('connect', (client) => client.on('error', () => undefined));
    this.#pool.on('error', (error) => console.warn(`Idle database connection: ${error.message}`));
  }

  async migrate(): Promise<void> {
    await this.#pool.query(SCHEMA + LOOPS_SCHEMA + ALERTS_SCHEMA);
  }

  /** Checks every agent for loops, for payments saved before the rule existed or changed. */
  async findAllLoops(): Promise<DetectedLoop[]> {
    const client = await this.#pool.connect();
    try {
      return await updateLoops(client);
    } finally {
      client.release();
    }
  }

  sendAlerts(options?: AlertOptions): Promise<void> {
    return sendAlerts(this.#pool, options);
  }

  /** The next ledger for the live indexer to read, or null before its first run. */
  async readNextLedger(): Promise<number | null> {
    const { rows } = await this.#pool.query<{ next_ledger: number }>(
      'select next_ledger from indexer_progress',
    );
    return rows[0]?.next_ledger ?? null;
  }

  async findChannels(addresses: string[]): Promise<Channel[]> {
    if (addresses.length === 0) return [];
    const { rows } = await this.#pool.query<Channel>(
      'select address, funder, recipient from channels where address = any($1)',
      [addresses],
    );
    return rows;
  }

  /**
   * Saves payments and the live indexer's place together, so a crash can neither skip nor repeat
   * any. A backfill passes no `nextLedger`, which leaves that place alone. Returns the loops these
   * payments revealed.
   */
  async save(
    payments: Payment[],
    channels: Channel[],
    nextLedger?: number,
  ): Promise<DetectedLoop[]> {
    const plainCutoff = new Date(Date.now() - PLAIN_RETENTION_MS);
    const kept = payments.filter(
      ({ type, paidAt }) => type !== 'plain' || new Date(paidAt) >= plainCutoff,
    );
    const client = await this.#pool.connect();
    let isBroken = false;
    try {
      await client.query('begin');
      await client.query(
        `insert into channels (address, funder, recipient)
         select address, funder, recipient
         from jsonb_to_recordset($1) as c (address text, funder text, recipient text)
         on conflict (address) do nothing`,
        [JSON.stringify(channels)],
      );
      await client.query(
        `insert into payments (event_id, type, session_event, channel, payer, from_address,
           to_address, amount, asset, ledger, paid_at, tx_hash, fee_payer)
         select "eventId", type, "sessionEvent", channel, payer, "from",
           "to", amount, 'USDC', ledger, "paidAt", "txHash", "feePayer"
         from jsonb_to_recordset($1) as p ("eventId" text, type text, "sessionEvent" text,
           channel text, payer text, "from" text, "to" text, amount numeric, ledger integer,
           "paidAt" timestamptz, "txHash" text, "feePayer" text)
         on conflict (event_id) do update set
           type = excluded.type, session_event = excluded.session_event,
           channel = excluded.channel, payer = excluded.payer,
           fee_payer = excluded.fee_payer`,
        [JSON.stringify(kept.map((payment) => ({ ...payment, amount: String(payment.amount) })))],
      );
      const payers = new Set(kept.filter(({ type }) => type !== 'plain').map(({ payer }) => payer));
      const loops = payers.size > 0 ? await updateLoops(client, [...payers]) : [];
      if (nextLedger !== undefined) {
        await client.query(
          `insert into indexer_progress (next_ledger) values ($1)
           on conflict (id) do update set next_ledger = excluded.next_ledger`,
          [nextLedger],
        );
        await client.query(`delete from payments where type = 'plain' and paid_at < $1`, [
          plainCutoff,
        ]);
      }
      await client.query('commit');
      return loops;
    } catch (error) {
      await client.query('rollback').catch(() => {
        isBroken = true;
      });
      throw error;
    } finally {
      client.release(isBroken);
    }
  }

  async close(): Promise<void> {
    await this.#pool.end();
  }
}
