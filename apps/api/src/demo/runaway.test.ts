import { expect, test, vi } from 'vitest';
import { MAX_PAYMENTS, RunawayAgents, TooManyAgentsError } from './runaway.js';

/** Agents whose payments wait until `finish` is called. */
function fakeWallet({ failEvery = 0 } = {}) {
  let open = false;
  const waiting: (() => void)[] = [];
  let calls = 0;
  let agents = 0;
  const pay = vi.fn(async () => {
    calls++;
    if (failEvery && calls % failEvery === 0) throw new Error('facilitator is busy');
    if (!open) await new Promise<void>((resolve) => waiting.push(resolve));
  });
  return {
    pay,
    createAgent: vi.fn(async () => ({ address: `agent-${++agents}`, pay })),
    finish: () => {
      open = true;
      waiting.forEach((resolve) => resolve());
    },
  };
}

test('an agent stops at its cap', async () => {
  const wallet = fakeWallet();
  const logs: string[] = [];
  wallet.finish();
  const agents = new RunawayAgents(wallet, (message) => logs.push(message));
  expect(await agents.release()).toBe('agent-1');
  await vi.waitFor(() => expect(logs).toEqual(['Runaway agent agent-1 stopped after 15 payments']));
  expect(wallet.createAgent).toHaveBeenCalledWith(MAX_PAYMENTS);
  expect(wallet.pay).toHaveBeenCalledTimes(MAX_PAYMENTS);
});

test('failed payments are made again, but not forever', async () => {
  const logs: string[] = [];
  const some = fakeWallet({ failEvery: 5 });
  some.finish();
  await new RunawayAgents(some, (message) => logs.push(message)).release();
  await vi.waitFor(() => expect(logs.at(-1)).toMatch(/stopped after 15 payments/));

  const all = fakeWallet({ failEvery: 1 });
  await new RunawayAgents(all, (message) => logs.push(message)).release();
  await vi.waitFor(() => expect(logs.at(-1)).toMatch(/stopped after 0 payments/));
  expect(all.pay.mock.calls.length).toBeLessThan(10);
});

test('only a few agents run at once', async () => {
  const wallet = fakeWallet();
  const agents = new RunawayAgents(wallet, () => undefined);
  const results = await Promise.allSettled([1, 2, 3, 4].map(() => agents.release()));
  expect(results.map(({ status }) => status)).toEqual([
    'fulfilled',
    'fulfilled',
    'fulfilled',
    'rejected',
  ]);
  expect(wallet.createAgent).toHaveBeenCalledTimes(3);

  wallet.finish();
  await vi.waitFor(async () => expect(await agents.release()).toBe('agent-4'));
});

test('a failed release frees its place', async () => {
  const wallet = fakeWallet();
  wallet.createAgent.mockRejectedValue(new Error('no funds'));
  const agents = new RunawayAgents(wallet, () => undefined);
  for (let index = 0; index < 5; index++) {
    await expect(agents.release()).rejects.toThrow('no funds');
  }
});

test('there is a daily limit', async () => {
  const wallet = fakeWallet();
  wallet.createAgent.mockRejectedValue(new Error('no funds'));
  const agents = new RunawayAgents(wallet, () => undefined);
  for (let index = 0; index < 300; index++) await agents.release().catch(() => undefined);
  await expect(agents.release()).rejects.toThrow(TooManyAgentsError);
});
