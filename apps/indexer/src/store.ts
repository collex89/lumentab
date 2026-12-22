import pg from 'pg';
import type { Channel, Payment } from './classify.js';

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
    fee_payer     text not null,
    check ((type = 'mpp_session') = (session_event is not null and channel is not null))
  );
  create index if not exists payments_payer_paid_at on payments (payer, paid_at desc);
  create index if not exists payments_type_paid_at on payments (type, paid_at desc);
  create index if not exists payments_tx_hash on payments (tx_hash);
  create table if not exists indexer_state (
    id     boolean primary key default true check (id),
    cursor text not null
  );
`;

/** Saves payments to Postgres. Amounts are in USDC base units, 10,000,000 to one USDC. */
export class Store {
  readonly #pool: pg.Pool;

  constructor(connectionString: string) {
    this.#pool = new pg.Pool({ connectionString, max: 2 });
    // Neon closes idle connections; the pool replaces them, so don't let that end the process.
    this.#pool.on('error', (error) => console.warn(`Idle database connection: ${error.message}`));
  }

  async migrate(): Promise<void> {
    await this.#pool.query(SCHEMA);
  }

  async readCursor(): Promise<string | null> {
    const { rows } = await this.#pool.query<{ cursor: string }>('select cursor from indexer_state');
    return rows[0]?.cursor ?? null;
  }

  async findChannels(addresses: string[]): Promise<Channel[]> {
    if (addresses.length === 0) return [];
    const { rows } = await this.#pool.query<Channel>(
      'select address, funder, recipient from channels where address = any($1)',
      [addresses],
    );
    return rows;
  }

  /** Saves a page and its cursor together, so a crash can neither skip nor repeat payments. */
  async savePage(payments: Payment[], channels: Channel[], cursor: string): Promise<void> {
    const client = await this.#pool.connect();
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
           channel = excluded.channel, payer = excluded.payer`,
        [
          JSON.stringify(
            payments.map((payment) => ({ ...payment, amount: String(payment.amount) })),
          ),
        ],
      );
      await client.query(
        `insert into indexer_state (cursor) values ($1)
         on conflict (id) do update set cursor = excluded.cursor`,
        [cursor],
      );
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.#pool.end();
  }
}
