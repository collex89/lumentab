import type { Pool } from 'pg';
import { LOOP_WINDOW_MINUTES } from './loops.js';
import { postWebhook } from './webhook.js';

export const ALERTS_SCHEMA = `
  create table if not exists watches (
    id          uuid primary key default gen_random_uuid(),
    address     text not null,
    webhook_url text not null,
    created_at  timestamptz not null default now(),
    unique (address, webhook_url)
  );
  -- One row per message, so its key is what stops a message being sent twice.
  create table if not exists alerts (
    watch_id    uuid not null references watches (id) on delete cascade,
    service     text not null,
    amount      numeric(39, 0) not null,
    started_at  timestamptz not null,
    kind        text not null check (kind in ('started', 'stopped')),
    attempts    integer not null default 0,
    next_try_at timestamptz not null default now(),
    sent_at     timestamptz,
    primary key (watch_id, service, amount, started_at, kind)
  );
`;

const MAX_ATTEMPTS = 6;

/**
 * A loop has stopped once it has paused for as long as the window, because after that new payments
 * make a new loop. Saying so any earlier could mean a message for every slow payment.
 */
const QUEUE_ALERTS = `
  insert into alerts (watch_id, service, amount, started_at, kind)
  select w.id, l.service, l.amount, l.started_at, 'started'
  from loops l join watches w on w.address = l.payer
  where l.last_paid_at > now() - interval '2 minutes'
  union all
  select w.id, l.service, l.amount, l.started_at, 'stopped'
  from loops l join watches w on w.address = l.payer
  where l.last_paid_at <= now() - $1::interval
    and (l.last_paid_at > w.created_at or exists (
      select 1 from alerts a
      where a.kind = 'started' and (a.watch_id, a.service, a.amount, a.started_at)
        = (w.id, l.service, l.amount, l.started_at)))
  on conflict do nothing
`;

/** Takes the alerts that are due, and sets when to try them again in case sending fails. */
const CLAIM_ALERTS = `
  update alerts a
  set attempts = attempts + 1, next_try_at = now() + interval '30 seconds' * 2 ^ attempts
  from watches w, loops l
  where w.id = a.watch_id and l.payer = w.address
    and (l.service, l.amount, l.started_at) = (a.service, a.amount, a.started_at)
    and a.sent_at is null and a.attempts < ${MAX_ATTEMPTS} and a.next_try_at <= now()
    -- "It's looping" is no use once it has stopped. The other message covers it.
    and (a.kind = 'stopped' or l.last_paid_at > now() - $1::interval)
  returning a.watch_id, a.service, a.amount::text as units, a.started_at, a.kind, a.attempts,
    w.webhook_url, l.payer, l.payments, l.last_paid_at,
    trim_scale(l.amount / 1e7)::text as amount, trim_scale(l.spent / 1e7)::text as spent,
    round(l.daily_cost / 1e7, 2)::text as daily_cost
`;

export interface AlertRow {
  watch_id: string;
  service: string;
  units: string;
  started_at: Date;
  kind: 'started' | 'stopped';
  attempts: number;
  webhook_url: string;
  payer: string;
  payments: number;
  last_paid_at: Date;
  amount: string;
  spent: string;
  daily_cost: string;
}

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-6)}`;

function describe(alert: AlertRow, statementUrl?: string): string {
  const { payments, amount, spent, daily_cost } = alert;
  const minutes = Math.max(
    1,
    Math.round((alert.last_paid_at.getTime() - alert.started_at.getTime()) / 60_000),
  );
  const paid =
    `paid ${short(alert.service)} ${amount} USDC ${payments} times in ` +
    `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, ${spent} USDC in total.`;
  const message =
    alert.kind === 'started'
      ? `Agent ${short(alert.payer)} looks stuck in a loop. It has ${paid} ` +
        `At this speed, 24 hours will cost ${daily_cost} USDC.`
      : `Agent ${short(alert.payer)} has stopped looping. It ${paid} ` +
        `It hasn’t made that payment for ${LOOP_WINDOW_MINUTES} minutes.`;
  return statementUrl ? `${message} ${statementUrl}` : message;
}

/** Discord and Slack each want their own field. Anything else gets the numbers too. */
export function toBody(alert: AlertRow, webUrl?: string): unknown {
  const statementUrl = webUrl && `${webUrl.replace(/\/$/, '')}/agents/${alert.payer}`;
  const message = describe(alert, statementUrl);
  const { hostname } = new URL(alert.webhook_url);
  if (hostname === 'discord.com' || hostname === 'discordapp.com') return { content: message };
  if (hostname === 'hooks.slack.com') return { text: message };
  return {
    event: `loop_${alert.kind}`,
    message,
    agent: alert.payer,
    service: alert.service,
    amount: alert.amount,
    payments: alert.payments,
    spent: alert.spent,
    dailyCost: alert.daily_cost,
    startedAt: alert.started_at.toISOString(),
    lastPaidAt: alert.last_paid_at.toISOString(),
    ...(statementUrl && { statementUrl }),
  };
}

export interface AlertOptions {
  /** Where the web app is, for a link to the statement. */
  webUrl?: string;
  /** Allows webhooks on this computer. */
  allowLocal?: boolean;
  log?: (message: string) => void;
}

/**
 * Sends each watched loop's messages: one when it starts and one when it stops. Only call it once
 * the indexer has caught up, or an old loop would look like a new one.
 */
export async function sendAlerts(
  pool: Pool,
  { webUrl, allowLocal, log = console.log }: AlertOptions = {},
): Promise<void> {
  const window = [`${LOOP_WINDOW_MINUTES} minutes`];
  await pool.query(QUEUE_ALERTS, window);
  const { rows } = await pool.query<AlertRow>(CLAIM_ALERTS, window);
  await Promise.all(
    rows.map(async (alert) => {
      // A webhook URL lets anyone post to it, so only its host is logged.
      const target = `${alert.kind} alert for ${short(alert.payer)} to ${new URL(alert.webhook_url).host}`;
      try {
        await postWebhook(alert.webhook_url, toBody(alert, webUrl), { allowLocal });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const next = alert.attempts < MAX_ATTEMPTS ? 'Will try again.' : 'Giving up.';
        log(`Could not send ${target}: ${reason}. ${next}`);
        return;
      }
      await pool.query(
        `update alerts set sent_at = now()
         where watch_id = $1 and service = $2 and amount = $3 and started_at = $4 and kind = $5`,
        [alert.watch_id, alert.service, alert.units, alert.started_at, alert.kind],
      );
      log(`Sent ${target}`);
    }),
  );
}
