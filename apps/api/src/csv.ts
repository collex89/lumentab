import type { StatementPayment } from './types.js';

const COLUMNS = [
  'paid_at',
  'amount_usdc',
  'protocol',
  'certainty',
  'service_address',
  'session_channel',
  'transaction_hash',
];

/** No quoting needed: every value is a date, number, address, hash or one of our own words. */
export function toCsv(payments: StatementPayment[]): string {
  const rows = payments.map((payment) => [
    payment.paidAt,
    payment.amount,
    payment.protocol,
    payment.certainty,
    payment.service,
    payment.channel ?? '',
    payment.txHash,
  ]);
  return [COLUMNS, ...rows].map((row) => `${row.join(',')}\r\n`).join('');
}
