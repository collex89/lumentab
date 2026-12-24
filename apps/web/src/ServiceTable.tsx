import type { ServiceTotal } from '@lumentab/api/types';
import { useState } from 'react';
import { Amount, decimalsIn } from './Amount';
import { formatMinute } from './format';
import { ServiceLink } from './ServiceLink';
import { TagLabel } from './tags';

const SERVICES_SHOWN = 8;

/** Who the agent paid, biggest first. */
export function ServiceTable({ services }: { services: ServiceTotal[] }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? services : services.slice(0, SERVICES_SHOWN);
  const decimals = decimalsIn(services.map(({ amount }) => amount));

  return (
    <section aria-labelledby="by-service">
      <h2 id="by-service">By service</h2>
      <table role="table" className="services">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">Service address</th>
            <th role="columnheader">Protocol</th>
            <th role="columnheader">Last paid (UTC)</th>
            <th role="columnheader" className="number">
              Payments
            </th>
            <th role="columnheader" className="number">
              USDC
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {shown.map((service) => (
            <tr key={service.address} role="row">
              <td role="cell" className="cell-service">
                <ServiceLink address={service.address} />
              </td>
              <td role="cell" className="cell-tag">
                {service.tags.map((tag) => (
                  <TagLabel key={`${tag.certainty} ${tag.protocol}`} tag={tag} />
                ))}
              </td>
              <td role="cell" className="cell-time">
                {formatMinute(service.lastPaidAt)}
              </td>
              <td role="cell" className="cell-count number">
                {service.payments.toLocaleString('en')}
                <span className="narrow-only">
                  {service.payments === 1 ? ' payment' : ' payments'}
                </span>
              </td>
              <td role="cell" className="cell-amount number">
                <Amount value={service.amount} decimals={decimals} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length < services.length && (
        <div className="more">
          <button type="button" onClick={() => setShowAll(true)}>
            Show all {services.length} services
          </button>
        </div>
      )}
    </section>
  );
}
