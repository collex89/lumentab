import type { ClientBase } from 'pg';

/**
 * An agent is looping when it makes this many payments of the same amount to the same service
 * within the window. In the week to 22 December 2026, 17 of 1,712 testnet agents did.
 */
export const LOOP_PAYMENTS = 10;
export const LOOP_WINDOW_MINUTES = 10;

export const LOOPS_SCHEMA = `
  create table if not exists loops (
    payer        text not null,
    service      text not null,
    amount       numeric(39, 0) not null,
    started_at   timestamptz not null,
    last_paid_at timestamptz not null,
    payments     integer not null,
    spent        numeric(39, 0) not null,
    -- What 24 hours would cost at the speed of the latest payments.
    daily_cost   numeric(39, 0) not null,
    detected_at  timestamptz not null default now(),
    primary key (payer, service, amount, started_at)
  );
  create index if not exists loops_last_paid_at on loops (last_paid_at desc);
`;

/**
 * Works from the saved payments rather than the new ones, so it gives the same answer whatever
 * order they arrive in. A loop runs from the first of its rapid payments until a pause as long as
 * the window.
 */
const UPDATE_LOOPS = `
  with spending as (
    select payer, to_address as service, amount, paid_at,
      row_number() over same as position,
      lag(paid_at) over same as previous,
      lag(paid_at, ${LOOP_PAYMENTS - 1}) over same as burst_start
    from payments
    where type <> 'plain' and (session_event is null or session_event = 'withdraw')
      and ($1::text[] is null or payer = any($1))
    window same as (partition by payer, to_address, amount order by paid_at, event_id)
  ),
  runs as (
    select *, count(*) filter (where paid_at - previous > $2::interval)
      over (partition by payer, service, amount order by position) as run
    from spending
  ),
  starts as (
    select payer, service, amount, run, min(burst_start) as started_at
    from runs
    where paid_at - burst_start <= $2::interval
    group by payer, service, amount, run
  ),
  found as (
    select payer, service, amount, started_at,
      max(paid_at) as last_paid_at,
      count(*) as payments,
      sum(amount) as spent,
      -- A ledger takes about 5 seconds, so payments can share a time but not beat that speed.
      round(amount * ${LOOP_PAYMENTS - 1} * 86400 / greatest(5, extract(epoch from
        max(paid_at) - (array_agg(burst_start order by position desc))[1]))) as daily_cost
    from runs
    join starts using (payer, service, amount, run)
    where paid_at >= started_at
    group by payer, service, amount, started_at
  ),
  gone as (
    delete from loops
    where ($1::text[] is null or payer = any($1))
      and (payer, service, amount, started_at) not in
        (select payer, service, amount, started_at from found)
  )
  insert into loops (payer, service, amount, started_at, last_paid_at, payments, spent, daily_cost)
  select payer, service, amount, started_at, last_paid_at, payments, spent, daily_cost
  from found
  order by payer, service, amount, started_at
  on conflict (payer, service, amount, started_at) do update set
    last_paid_at = excluded.last_paid_at, payments = excluded.payments,
    spent = excluded.spent, daily_cost = excluded.daily_cost
  returning payer, service, detected_at = now() as is_new
`;

export interface DetectedLoop {
  payer: string;
  service: string;
}

/** Brings the stored loops of these agents up to date, or everyone's. Returns the new ones. */
export async function updateLoops(client: ClientBase, payers?: string[]): Promise<DetectedLoop[]> {
  const { rows } = await client.query<DetectedLoop & { is_new: boolean }>(UPDATE_LOOPS, [
    payers ?? null,
    `${LOOP_WINDOW_MINUTES} minutes`,
  ]);
  return rows.filter((row) => row.is_new).map(({ payer, service }) => ({ payer, service }));
}
