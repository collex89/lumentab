import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { poll } from './poll';

const page = { hidden: false };

beforeEach(() => {
  vi.useFakeTimers();
  page.hidden = false;
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', page);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('loads at once, then again after each delay', async () => {
  const load = vi.fn(async () => 1000);
  const stop = poll(load);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(load).toHaveBeenCalledTimes(3);
  stop();
});

test('stops when load returns null', async () => {
  const load = vi.fn(async () => null);
  poll(load);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(load).toHaveBeenCalledTimes(1);
});

test('waits while the tab is hidden', async () => {
  const load = vi.fn(async () => 1000);
  const stop = poll(load);
  page.hidden = true;
  await vi.advanceTimersByTimeAsync(5000);
  expect(load).toHaveBeenCalledTimes(1);
  page.hidden = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(load).toHaveBeenCalledTimes(2);
  stop();
});

test('ends during a request without loading again', async () => {
  const signals: AbortSignal[] = [];
  const load = vi.fn(async (signal: AbortSignal) => {
    signals.push(signal);
    return 1000;
  });
  poll(load)();
  await vi.advanceTimersByTimeAsync(5000);
  expect(load).toHaveBeenCalledTimes(1);
  expect(signals[0]!.aborted).toBe(true);
});
