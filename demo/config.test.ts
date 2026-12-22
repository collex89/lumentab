import { expect, test, vi } from 'vitest';

vi.stubEnv('USDC_CONTRACT', 'test');
const { toBaseUnits } = await import('./config.js');

test.each([
  ['0.01', 100_000n],
  ['0.5', 5_000_000n],
  ['20', 200_000_000n],
  ['0.0000001', 1n],
])('%s USDC is %s base units', (amount, expected) => {
  expect(toBaseUnits(amount)).toBe(expected);
});

test.each(['', '-1', '1.', '0.00000001', '1e3'])('rejects %j', (amount) => {
  expect(() => toBaseUnits(amount)).toThrow('Invalid USDC amount');
});
