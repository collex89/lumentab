/**
 * Saves the raw events and envelopes of our demo payments, plus two unrelated transactions, to
 * fixtures/transactions.json. RPC drops them after about a week; the tests need them for longer.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { rpc } from '@stellar/stellar-sdk';
import { eventFilters } from '../src/events.js';

const CLASSIC_PAYMENT = '607fba6d71a6fd8cafdd1f9f72d57e5442ff562d6c11ccb75b8fc82b77e815f7';
const DEFI_CALL = 'a1830a29bd2e2de6014ccea41e2f4f5a3e6e02299339cb2210223f760bcfb4f2';

const usdc = process.env.USDC_CONTRACT;
if (!usdc) throw new Error('USDC_CONTRACT is not set');
const server = new rpc.Server(process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org');
const demo = JSON.parse(
  await readFile(new URL('../../../demo/hashes.json', import.meta.url), 'utf8'),
) as { payments: { hash: string }[] };

const transactions: Record<string, { envelopeXdr: string; events: rpc.Api.RawEventResponse[] }> =
  {};
for (const hash of [...demo.payments.map((payment) => payment.hash), CLASSIC_PAYMENT, DEFI_CALL]) {
  const { envelopeXdr, ledger } = await server._getTransaction(hash);
  if (!envelopeXdr || !ledger) throw new Error(`RPC no longer has ${hash}`);
  const { events } = await server._getEvents({
    startLedger: ledger,
    endLedger: ledger + 1,
    filters: eventFilters(usdc),
    limit: 1000,
  });
  transactions[hash] = { envelopeXdr, events: events.filter((event) => event.txHash === hash) };
}
await writeFile(
  new URL('../fixtures/transactions.json', import.meta.url),
  `${JSON.stringify(transactions, null, 2)}\n`,
);
console.log(`Saved ${Object.keys(transactions).length} transactions`);
