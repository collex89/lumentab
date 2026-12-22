import { Contract, nativeToScVal, xdr, type rpc } from '@stellar/stellar-sdk';
import { describe, expect, test } from 'vitest';
import { groupByTransaction, readRange } from './chain.js';
import { AGENT, SELLER } from './testing/fixtures.js';

const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const transfer = (ledger: number, index: number, txHash: string): rpc.Api.EventResponse => ({
  id: `${ledger}-${index}`,
  type: 'contract',
  ledger,
  ledgerClosedAt: '2026-12-22T00:00:00Z',
  transactionIndex: 1,
  operationIndex: 0,
  txHash,
  contractId: new Contract(USDC),
  topic: [
    xdr.ScVal.scvSymbol('transfer'),
    nativeToScVal(AGENT, { type: 'address' }),
    nativeToScVal(SELLER, { type: 'address' }),
  ],
  value: nativeToScVal(1n, { type: 'i128' }),
});

test('groups events by transaction and skips ones that only look like ours', () => {
  const lookalike = { ...transfer(11, 1, 'c'), topic: [xdr.ScVal.scvSymbol('withdraw')] };
  const groups = groupByTransaction([
    transfer(10, 0, 'a'),
    transfer(10, 1, 'a'),
    transfer(11, 0, 'b'),
    lookalike,
  ]);
  expect([...groups].map(([hash, events]) => [hash, events.length])).toEqual([
    ['a', 2],
    ['b', 1],
  ]);
});

describe('readRange', () => {
  const tooExpensive = { code: -32001, message: 'request exceeded processing limit threshold' };

  /** One event per ledger, from a server that refuses more than `max` ledgers at a time. */
  const serverWithLimit = (max: number) => async (first: number, last: number) => {
    if (last - first + 1 > max) throw tooExpensive;
    return Array.from({ length: last - first + 1 }, (_, i) => transfer(first + i, 0, 'a'));
  };

  test.each([1, 3, 100])('reads every ledger once, in order, at most %i at a time', async (max) => {
    const events = await readRange(5, 21, serverWithLimit(max));
    expect(events.map(({ ledger }) => ledger)).toEqual(Array.from({ length: 17 }, (_, i) => 5 + i));
  });

  test('splits a range whose response is full, because events may be missing', async () => {
    const full = new Array<rpc.Api.EventResponse>(10_000).fill(transfer(1, 0, 'a'));
    const events = await readRange(1, 2, async (first, last) =>
      first === last ? [transfer(first, 0, 'a')] : full,
    );
    expect(events.map(({ ledger }) => ledger)).toEqual([1, 2]);
  });

  test('gives up when a single ledger is refused, and passes other errors on', async () => {
    await expect(readRange(1, 4, serverWithLimit(0))).rejects.toBe(tooExpensive);
    const offline = new Error('offline');
    await expect(readRange(1, 4, () => Promise.reject(offline))).rejects.toBe(offline);
  });
});
