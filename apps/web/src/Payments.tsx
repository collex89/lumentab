import type { PaymentPage } from '@lumentab/api/types';
import { useState } from 'react';
import { Amount, decimalsIn } from './Amount';
import { ApiError, fetchPayments } from './api';
import { formatSecond } from './format';
import { ServiceLink } from './ServiceLink';
import { TagLabel } from './tags';

/** Adds payments that arrived since to the pages already loaded. */
function prepend(firstPage: PaymentPage, loaded: PaymentPage): PaymentPage {
  const known = new Set(loaded.payments.map(({ id }) => id));
  const added = firstPage.payments.filter(({ id }) => !known.has(id));
  // If the whole page is new, some between the two may be missing, so start again from the top.
  if (added.length === firstPage.payments.length) return firstPage;
  return { payments: [...added, ...loaded.payments], nextBefore: loaded.nextBefore };
}

export function Payments({
  address,
  firstPage,
  total,
}: {
  address: string;
  firstPage: PaymentPage;
  total: number;
}) {
  // Set once older pages are loaded. Until then the first page is the whole list.
  const [extended, setExtended] = useState<PaymentPage | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | { error: string }>('idle');
  const { payments, nextBefore } = extended ? prepend(firstPage, extended) : firstPage;
  const decimals = decimalsIn(payments.map(({ amount }) => amount));

  async function loadOlder(before: string) {
    setStatus('loading');
    try {
      const page = await fetchPayments(address, before);
      setExtended({ payments: [...payments, ...page.payments], nextBefore: page.nextBefore });
      setStatus('idle');
    } catch (error) {
      setStatus({
        error: error instanceof ApiError ? error.message : 'Older payments could not be loaded.',
      });
    }
  }

  return (
    <section aria-labelledby="payments">
      <h2 id="payments">Payments, newest first</h2>
      <table role="table" className="payments">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">Time (UTC)</th>
            <th role="columnheader">Service address</th>
            <th role="columnheader">Protocol</th>
            <th role="columnheader">Transaction</th>
            <th role="columnheader" className="number">
              USDC
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {payments.map((payment) => (
            <tr key={payment.id} role="row">
              <td role="cell" className="cell-time">
                <time dateTime={payment.paidAt}>{formatSecond(payment.paidAt)}</time>
              </td>
              <td role="cell" className="cell-service">
                <ServiceLink address={payment.service} />
              </td>
              <td role="cell" className="cell-tag">
                <TagLabel tag={payment} />
              </td>
              <td role="cell" className="cell-transaction">
                <a
                  className="address"
                  href={`https://stellar.expert/explorer/testnet/tx/${payment.txHash}`}
                  title={payment.txHash}
                  target="_blank"
                  rel="noreferrer"
                >
                  {payment.txHash.slice(0, 8)}…
                </a>
              </td>
              <td role="cell" className="cell-amount number">
                <Amount value={payment.amount} decimals={decimals} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {nextBefore && (
        <div className="more">
          <button
            type="button"
            disabled={status === 'loading'}
            onClick={() => void loadOlder(nextBefore)}
          >
            {status === 'loading' ? 'Loading…' : 'Show older payments'}
          </button>
          <span role="status">
            {typeof status === 'object'
              ? status.error
              : `Showing ${payments.length.toLocaleString('en')} of ${total.toLocaleString('en')}`}
          </span>
        </div>
      )}
    </section>
  );
}
