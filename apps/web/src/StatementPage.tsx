import type { Statement } from '@lumentab/api/types';
import { useEffect, useState } from 'react';
import { AlertForm } from './AlertForm';
import { Amount, decimalsIn } from './Amount';
import { ApiError, csvUrl, fetchStatement } from './api';
import { DayChart } from './DayChart';
import { addUsdc, formatMinute, plural, usdc } from './format';
import { Loops } from './Loops';
import { isReleased } from './navigation';
import { Payments } from './Payments';
import { ReleasedNote } from './ReleasedNote';
import { CatchingUpNote, WakingNote } from './ServerNotes';
import { ServiceLink } from './ServiceLink';
import { describeTag, TagLabel } from './tags';

/** Ledgers close about every 5 seconds, so nothing new appears faster than that. */
const REFRESH_MS = 5_000;

type Loaded = { statement: Statement } | { error: ApiError };

export function StatementPage({ address }: { address: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    fetchStatement(address, request.signal).then(
      (statement) => setLoaded({ statement }),
      (error: unknown) => {
        if (request.signal.aborted) return;
        setLoaded({
          error:
            error instanceof ApiError
              ? error
              : new ApiError('The statement could not be read. Try again shortly.', true),
        });
      },
    );
    return () => request.abort();
  }, [address, attempt]);

  const isLoaded = loaded !== null && 'statement' in loaded;
  useEffect(() => {
    if (!isLoaded) return;
    const request = new AbortController();
    let timer: number;
    const refresh = async () => {
      if (!document.hidden) {
        // Keep showing the last statement if a refresh fails; the next one may work.
        await fetchStatement(address, request.signal).then(
          (statement) => setLoaded({ statement }),
          () => undefined,
        );
      }
      if (!request.signal.aborted) timer = window.setTimeout(refresh, REFRESH_MS);
    };
    timer = window.setTimeout(refresh, REFRESH_MS);
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [address, isLoaded]);

  if (!loaded) {
    return (
      <>
        <WakingNote />
        <StatementSkeleton />
      </>
    );
  }

  if ('error' in loaded) {
    const { error } = loaded;
    return (
      <section className="sheet message" role="alert">
        <h1>{error.canRetry ? 'The statement didn’t load' : 'Check the address'}</h1>
        <p>{error.message}</p>
        {error.canRetry && (
          <button
            type="button"
            onClick={() => {
              setLoaded(null);
              setAttempt(attempt + 1);
            }}
          >
            Try again
          </button>
        )}
      </section>
    );
  }

  const { statement } = loaded;
  return (
    <>
      <CatchingUpNote coverage={statement.coverage} />
      {isReleased() && <ReleasedNote statement={statement} />}
      {statement.total.payments > 0 ? (
        <FullStatement statement={statement} />
      ) : (
        !isReleased() && <EmptyStatement statement={statement} />
      )}
    </>
  );
}

const SERVICES_SHOWN = 8;

function FullStatement({ statement }: { statement: Statement }) {
  const [allServices, setAllServices] = useState(false);
  const { address, total, byDay, byService, byTag, coverage } = statement;
  const likely = byTag.filter(({ certainty }) => certainty === 'likely');
  const tagDecimals = decimalsIn(byTag.map(({ amount }) => amount));
  const serviceDecimals = decimalsIn(byService.map(({ amount }) => amount));

  return (
    <article className="sheet">
      <Loops loops={statement.loops} />
      <header className="summary">
        <h1>
          This agent paid {usdc(total.amount)} USDC to {plural(byService.length, 'service')} in{' '}
          {plural(total.payments, 'payment')}.
        </h1>
        <AgentAddress address={address} />
        <p>
          {total.payments === 1
            ? `Paid ${formatMinute(statement.firstPaidAt!)} UTC.`
            : `First paid ${formatMinute(statement.firstPaidAt!)}, last paid ${formatMinute(statement.lastPaidAt!)} UTC.`}{' '}
          {likely.length > 0 &&
            (likely.length === byTag.length
              ? 'All of it is likely, not confirmed.'
              : `${usdc(addUsdc(likely.map(({ amount }) => amount)))} USDC of the total is likely, not confirmed.`)}
        </p>
        <a className="button" href={csvUrl(address)} download>
          Download CSV
        </a>
      </header>

      <div className="overview">
        <section aria-labelledby="by-day">
          <h2 id="by-day">Paid per day, USDC</h2>
          {coverage && <DayChart byDay={byDay} coverage={coverage} />}
        </section>

        <section aria-labelledby="by-protocol">
          <h2 id="by-protocol">By protocol</h2>
          <ul className="protocols">
            {byTag.map((tag) => (
              <li key={`${tag.certainty} ${tag.protocol}`}>
                <TagLabel tag={tag} />
                <Amount value={tag.amount} decimals={tagDecimals} />
                <p>
                  {plural(tag.payments, 'payment')}. {describeTag(tag)?.reason}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>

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
            {(allServices ? byService : byService.slice(0, SERVICES_SHOWN)).map((service) => (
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
                  <Amount value={service.amount} decimals={serviceDecimals} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!allServices && byService.length > SERVICES_SHOWN && (
          <div className="more">
            <button type="button" onClick={() => setAllServices(true)}>
              Show all {byService.length} services
            </button>
          </div>
        )}
      </section>

      <AlertForm key={address} address={address} />

      <Payments address={address} firstPage={statement} total={total.payments} />

      {coverage && (
        <footer>
          LumenTab has read testnet USDC payments from {formatMinute(coverage.from)} to{' '}
          {formatMinute(coverage.to)} UTC. Anything outside that isn’t counted here.
        </footer>
      )}
    </article>
  );
}

function EmptyStatement({ statement: { address, coverage } }: { statement: Statement }) {
  return (
    <section className="sheet message">
      <h1>No agent payments from this address</h1>
      <AgentAddress address={address} />
      <p>
        {coverage
          ? `We looked at USDC payments on Stellar testnet from ${formatMinute(coverage.from)} to ${formatMinute(coverage.to)} UTC. `
          : 'LumenTab hasn’t indexed any payments yet. '}
        Ordinary transfers don’t count, and neither does money this address received.
      </p>
      <p>Check that you pasted the address that pays, not the service it pays.</p>
    </section>
  );
}

function AgentAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <p className="agent-address">
      <code>{address}</code>
      <button
        type="button"
        className="quiet"
        onClick={() => {
          navigator.clipboard.writeText(address).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </p>
  );
}

function StatementSkeleton() {
  return (
    <div className="sheet skeleton" role="status">
      <span className="visually-hidden">Loading the statement</span>
      <div style={{ width: '70%', height: '2.25rem' }} />
      <div style={{ width: '50%' }} />
      <div style={{ height: '15rem' }} />
      <div />
      <div />
      <div />
    </div>
  );
}
