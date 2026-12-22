import { expect, test } from 'vitest';
import { addUsdc, axisTicks, daysBetween, usdc } from './format';

test('amounts keep every digit and at least two decimals', () => {
  expect(usdc('0')).toBe('0.00');
  expect(usdc('0.5')).toBe('0.50');
  expect(usdc('0.00072')).toBe('0.00072');
  expect(usdc('1234567.0000001')).toBe('1,234,567.0000001');
});

test('adding amounts leaves no floating point noise', () => {
  expect(addUsdc(['0.1', '0.2'])).toBe('0.3');
});

test('days run across a month end, both ends included', () => {
  expect(daysBetween('2026-12-31T23:00:00Z', '2027-01-01T01:00:00Z')).toEqual([
    '2026-12-31',
    '2027-01-01',
  ]);
});

test('axis ticks are round and reach the largest value', () => {
  expect(axisTicks(0.51)).toEqual([0, 0.2, 0.4, 0.6]);
  expect(axisTicks(0.0216)).toEqual([0, 0.01, 0.02, 0.03]);
  expect(axisTicks(300)).toEqual([0, 100, 200, 300]);
  expect(axisTicks(0)).toEqual([0, 1]);
});
