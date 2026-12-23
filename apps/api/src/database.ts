import pg from 'pg';
import { summarize, toTag, type PaymentType, type SpendingGroup } from './statement.js';
import type {
  AgentLoop,
  Loop,
  Overview,
  PaymentPage,
  Statement,
  StatementPayment,
} from './types.js';
import { toUsdc } from './usdc.js';

/** What counts as spending. In a session, only the seller's withdrawal does. */
const IS_SPENDING = `type <> 'plain' and (session_event is null or session_event = 'withdraw')`;
const SPENT_BY_AGENT = `payer = $1 and ${IS_SPENDING}`;

const IS_RUNNING = `(last_paid_at > now() - interval '2 minutes')`;
const LOOP_COLUMNS = `payer, service, amount::text, payments, spent::text, daily_cost::text,
  started_at, last_paid_at, ${IS_RUNNING} as is_running`;
/** How many loops the home page lists at most, of each kind. */
const LOOPS_SHOWN = 8;

interface PaymentRow {
  event_id: string;
  type: PaymentType;
  paid_at: Date;
  amount: string;
  to_address: string;
  channel: string | null;
  tx_hash: string;
}

interface LoopRow {
  payer: string;
  service: string;
  amount: string;
  payments: number;
  spent: string;
  daily_cost: string;
  started_at: Date;
  last_paid_at: Date;
  is_running: boolean;
}

/** Enough for a team, and few enough that one loop can't be used to flood somebody's server. */
const MAX_WATCHES_PER_AGENT = 20;

/** Reads what the indexer saved. The indexer owns the tables; the API only writes watches. */
export class Database {
  readonly #pool: pg.Pool;

  constructor(connectionString: string) {
    this.#pool = new pg.Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 10_000,
      // Opening a connection to a hosted database takes about a second, so keep them for a while.
      idleTimeoutMillis: 4 * 60_000,
    });
    // Neon closes idle connections; the pool replaces them, so don't let that end the process.
    this.#pool.on('error', (error) => console.warn(`Idle database connection: ${error.message}`));
  }

  async readStatement(address: string, pageSize: number): Promise<Statement> {
    const [groups, page, coverage, loops] = await Promise.all([
      this.#readSpending(address),
      this.readPayments(address, pageSize),
      this.#readCoverage(),
      this.readLoops(address),
    ]);
    return { address, ...summarize(groups), ...page, coverage, loops };
  }

  async readPayments(address: string, pageSize: number, before?: string): Promise<PaymentPage> {
    // Event IDs are fixed-width and in chain order, so they sort payments made in the same second.
    const { rows } = await this.#pool.query<PaymentRow>(
      `select event_id, type, paid_at, amount::text, to_address, channel, tx_hash
       from payments
       where ${SPENT_BY_AGENT}
         and ($2::text is null or (paid_at, event_id) <
           (select paid_at, event_id from payments where event_id = $2))
       order by paid_at desc, event_id desc
       limit $3`,
      [address, before ?? null, pageSize + 1],
    );
    const payments = rows.slice(0, pageSize).map(toPayment);
    return { payments, nextBefore: rows.length > pageSize ? payments.at(-1)!.id : null };
  }

  async readAllPayments(address: string): Promise<StatementPayment[]> {
    const { rows } = await this.#pool.query<PaymentRow>(
      `select event_id, type, paid_at, amount::text, to_address, channel, tx_hash
       from payments
       where ${SPENT_BY_AGENT}
       order by paid_at desc, event_id desc`,
      [address],
    );
    return rows.map(toPayment);
  }

  async readLoops(address: string): Promise<Loop[]> {
    const { rows } = await this.#pool.query<LoopRow>(
      `select ${LOOP_COLUMNS} from loops where payer = $1 order by last_paid_at desc`,
      [address],
    );
    return rows.map(toLoop);
  }

  /** What's happening across every agent. `demoService` is who our own demo agents pay. */
  async readOverview(demoService?: string): Promise<Omit<Overview, 'canRelease'>> {
    const demo = [demoService ?? ''];
    const [running, recent, counts, tags, coverage] = await Promise.all([
      this.#pool.query<LoopRow>(
        `select ${LOOP_COLUMNS} from loops where ${IS_RUNNING}
         order by daily_cost desc limit ${LOOPS_SHOWN}`,
      ),
      this.#pool.query<LoopRow>(
        `select ${LOOP_COLUMNS} from loops where not ${IS_RUNNING} and service <> $1
         order by last_paid_at desc limit ${LOOPS_SHOWN}`,
        demo,
      ),
      this.#pool.query<{ agents: number; looping: number }>(
        `select (select count(distinct payer)::int from payments
             where ${IS_SPENDING} and to_address <> $1) as agents,
           (select count(distinct payer)::int from loops where service <> $1) as looping`,
        demo,
      ),
      this.#pool.query<{ type: PaymentType; payments: number; units: string }>(
        `select type, count(*)::int as payments, sum(amount)::text as units
         from payments where ${IS_SPENDING} group by type order by payments desc`,
      ),
      this.#readCoverage(),
    ]);
    const toAgentLoop = (row: LoopRow): AgentLoop => ({
      ...toLoop(row),
      agent: row.payer,
      isDemo: row.service === demoService,
    });
    return {
      running: running.rows.map(toAgentLoop),
      recent: recent.rows.map(toAgentLoop),
      agents: counts.rows[0]!.agents,
      loopingAgents: counts.rows[0]!.looping,
      byTag: tags.rows.map(({ type, payments, units }) => ({
        ...toTag(type),
        payments,
        amount: toUsdc(BigInt(units)),
      })),
      coverage,
    };
  }

  /** Adds a watch, or finds the one that exists. Returns its ID, or null if there are too many. */
  async addWatch(address: string, webhookUrl: string): Promise<string | null> {
    const { rows } = await this.#pool.query<{ id: string }>(
      `insert into watches (address, webhook_url)
       select $1, $2
       where (select count(*) from watches where address = $1 and webhook_url <> $2) < $3
       on conflict (address, webhook_url) do update set address = excluded.address
       returning id`,
      [address, webhookUrl, MAX_WATCHES_PER_AGENT],
    );
    return rows[0]?.id ?? null;
  }

  async removeWatch(id: string): Promise<boolean> {
    const { rowCount } = await this.#pool.query('delete from watches where id = $1', [id]);
    return rowCount === 1;
  }

  async #readSpending(address: string): Promise<SpendingGroup[]> {
    const { rows } = await this.#pool.query<{
      day: string;
      type: PaymentType;
      service: string;
      payments: number;
      units: string;
      first_paid_at: Date;
      last_paid_at: Date;
    }>(
      `select to_char(paid_at at time zone 'UTC', 'YYYY-MM-DD') as day, type,
         to_address as service, count(*)::int as payments, sum(amount)::text as units,
         min(paid_at) as first_paid_at, max(paid_at) as last_paid_at
       from payments
       where ${SPENT_BY_AGENT}
       group by 1, 2, 3`,
      [address],
    );
    return rows.map((row) => ({
      day: row.day,
      type: row.type,
      service: row.service,
      payments: row.payments,
      units: BigInt(row.units),
      firstPaidAt: row.first_paid_at,
      lastPaidAt: row.last_paid_at,
    }));
  }

  async #readCoverage(): Promise<Statement['coverage']> {
    // Plain transfers are frequent, so the newest one shows how far the indexer has got.
    const { rows } = await this.#pool.query<{ from: Date | null; to: Date | null }>(
      'select min(paid_at) as "from", max(paid_at) as "to" from payments',
    );
    const { from, to } = rows[0]!;
    return from && to ? { from: from.toISOString(), to: to.toISOString() } : null;
  }

  async close(): Promise<void> {
    await this.#pool.end();
  }
}

const toLoop = (row: LoopRow): Loop => ({
  service: row.service,
  amount: toUsdc(BigInt(row.amount)),
  payments: row.payments,
  spent: toUsdc(BigInt(row.spent)),
  dailyCost: toUsdc(BigInt(row.daily_cost)),
  startedAt: row.started_at.toISOString(),
  lastPaidAt: row.last_paid_at.toISOString(),
  isRunning: row.is_running,
});

const toPayment = (row: PaymentRow): StatementPayment => ({
  id: row.event_id,
  ...toTag(row.type),
  paidAt: row.paid_at.toISOString(),
  amount: toUsdc(BigInt(row.amount)),
  service: row.to_address,
  channel: row.channel,
  txHash: row.tx_hash,
});
