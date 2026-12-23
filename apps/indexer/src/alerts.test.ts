import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { toBody, type AlertRow } from './alerts.js';
import { AGENT, SELLER, startTestDatabase, type TestDatabase } from './testing/database.js';
import { isPublicAddress, postWebhook } from './webhook.js';

let database: TestDatabase;
let webhookUrl: string;
let received: Record<string, unknown>[] = [];
let status = 200;

const receiver = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  received.push(JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>);
  response.writeHead(status, { location: '/elsewhere' }).end();
});

beforeAll(async () => {
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
  webhookUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/secret-path`;
  database = await startTestDatabase();
}, 30_000);

afterAll(async () => {
  receiver.close();
  await database.stop();
});

beforeEach(async () => {
  await database.clear();
  received = [];
  status = 200;
});

const logs: string[] = [];
const send = () =>
  database.store.sendAlerts({
    webUrl: 'https://lumentab.example/',
    allowLocal: true,
    log: (message) => logs.push(message),
  });

const watch = (createdMinutesAgo = 0) =>
  database.exec(`insert into watches (address, webhook_url, created_at)
    values ('${AGENT}', '${webhookUrl}', now() - interval '${createdMinutesAgo} minutes')`);

/** A payment every 6 seconds, the last one `endedSecondsAgo`. */
const pay = (count: number, endedSecondsAgo = 0) =>
  database.savePayments(
    Array.from({ length: count }, (_, index) => {
      const time = Date.now() - (endedSecondsAgo + (count - 1 - index) * 6) * 1000;
      return {
        eventId: `${time}-${index}`,
        type: 'x402' as const,
        sessionEvent: null,
        channel: null,
        payer: AGENT,
        from: AGENT,
        to: SELLER,
        amount: 100_000n,
        ledger: 1,
        paidAt: new Date(time).toISOString(),
        txHash: 'hash',
        feePayer: null,
      };
    }),
  );

const events = () => received.map(({ event }) => event);

/** Moves everything back in time, as if this many minutes had passed. */
const pass = (minutes: number) =>
  database.exec(`
    update payments set paid_at = paid_at - interval '${minutes} minutes';
    update loops set started_at = started_at - interval '${minutes} minutes',
      last_paid_at = last_paid_at - interval '${minutes} minutes';
    update alerts set started_at = started_at - interval '${minutes} minutes',
      next_try_at = next_try_at - interval '${minutes} minutes';
    update watches set created_at = created_at - interval '${minutes} minutes';`);

test('a loop sends one message when it starts and one when it stops', async () => {
  await watch();
  await pay(9);
  await send();
  expect(received).toEqual([]);

  await pay(1);
  await send();
  expect(received).toHaveLength(1);
  expect(received[0]).toMatchObject({
    event: 'loop_started',
    agent: AGENT,
    service: SELLER,
    amount: '0.01',
    payments: 10,
    spent: '0.1',
    statementUrl: `https://lumentab.example/agents/${AGENT}`,
  });
  expect(received[0]!.message).toMatch(
    /^Agent GC4MNL…LS5CMQ looks stuck in a loop\. It has paid GD4FCM…7O4BQI 0\.01 USDC 10 times in 1 minute, 0\.1 USDC in total\. At this speed, 24 hours will cost [\d.]+ USDC\. https/,
  );

  for (let index = 0; index < 5; index++) {
    await pay(1);
    await send();
  }
  expect(events()).toEqual(['loop_started']);

  await pass(9);
  await send();
  expect(events()).toEqual(['loop_started']);
  await pass(2);
  await send();
  await send();
  expect(events()).toEqual(['loop_started', 'loop_stopped']);
  expect(received[1]).toMatchObject({ payments: 15, spent: '0.15' });
});

test('sending twice at once still sends one message', async () => {
  await watch();
  await pay(10);
  await Promise.all([send(), send(), send()]);
  expect(events()).toEqual(['loop_started']);
});

test('a loop that came and went while the indexer was down sends only the second message', async () => {
  await watch(60);
  await pay(12, 20 * 60);
  await send();
  expect(events()).toEqual(['loop_stopped']);
});

test('loops from before the watch are not sent, unless one is still running', async () => {
  await pay(10, 20 * 60);
  await watch();
  await send();
  expect(received).toEqual([]);
  await pay(10);
  await send();
  expect(events()).toEqual(['loop_started']);
});

test('a failed message is tried again later, then given up on', async () => {
  await watch();
  await pay(10);
  status = 500;
  await send();
  await send(); // Too soon to try again.
  expect(received).toHaveLength(1);
  expect(logs.at(-1)).toMatch(/it answered with 500\. Will try again\.$/);
  expect(logs.join()).not.toContain('secret-path');

  status = 200;
  await database.exec('update alerts set next_try_at = now()');
  await send();
  await send();
  expect(events()).toEqual(['loop_started', 'loop_started']);

  await database.exec('update alerts set sent_at = null, attempts = 6, next_try_at = now()');
  await send();
  expect(received).toHaveLength(2);
});

test('Discord and Slack get the message in the field they read', () => {
  const alert: AlertRow = {
    watch_id: '',
    service: SELLER,
    units: '100000',
    started_at: new Date(0),
    kind: 'stopped',
    attempts: 1,
    webhook_url: 'https://discord.com/api/webhooks/1/token',
    payer: AGENT,
    payments: 20,
    last_paid_at: new Date(180_000),
    amount: '0.01',
    spent: '0.2',
    daily_cost: '86.40',
  };
  const message =
    'Agent GC4MNL…LS5CMQ has stopped looping. It paid GD4FCM…7O4BQI 0.01 USDC 20 times in ' +
    '3 minutes, 0.2 USDC in total. It hasn’t made that payment for 10 minutes.';
  expect(toBody(alert)).toEqual({ content: message });
  expect(toBody({ ...alert, webhook_url: 'https://hooks.slack.com/services/x' })).toEqual({
    text: message,
  });
});

test('a redirect is a failure, not somewhere else to send the message', async () => {
  status = 302;
  await expect(postWebhook(webhookUrl, {}, { allowLocal: true })).rejects.toThrow('302');
  expect(received).toHaveLength(1);
});

test('webhooks cannot reach private addresses', async () => {
  for (const url of [
    'https://127.0.0.1/',
    'https://2130706433/', // 127.0.0.1 as one number.
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/',
    'https://[::ffff:10.0.0.1]/',
    'https://localhost/',
  ]) {
    await expect(postWebhook(url, {}), url).rejects.toThrow('private address');
  }
  await expect(postWebhook(webhookUrl, {})).rejects.toThrow('not an HTTPS URL');
  expect(received).toEqual([]);

  expect(isPublicAddress('8.8.8.8')).toBe(true);
  expect(isPublicAddress('2606:4700::1111')).toBe(true);
  expect(isPublicAddress('2002:7f00:1::')).toBe(false);
  expect(isPublicAddress('fd00::1')).toBe(false);
});
