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
import { poll } from './poll';
import { ProtocolTotals } from './ProtocolTotals';
import { ReleasedNote } from './ReleasedNote';
import { CatchingUpNote, WakingNote } from './ServerNotes';
import { ServiceTable } from './ServiceTable';

/** Ledgers close about every 5 seconds, so nothing new appears faster than that. */
const REFRESH_MS = 5_000;

const UNKNOWN_ERROR = new ApiError('The statement could not be read. Try again shortly.', true);

type Loaded = { statement: Statement } | { error: ApiError };

export function StatementPage({ address }: { address: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let hasStatement = false;
    return poll(async (signal) => {
      try {
        const statement = await fetchStatement(address, signal);
        hasStatement = true;
        setLoaded({ statement });
      } catch (error) {
        if (signal.aborted) return null;
        // Keep showing the last statement if a refresh fails; the next one may work.
        if (!hasStatement) {
          setLoaded({ error: error instanceof ApiError ? error : UNKNOWN_ERROR });
          return null;
        }
      }
      return REFRESH_MS;
    });
  }, [address, attempt]);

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

function FullStatement({ statement }: { statement: Statement }) {
  const { address, total, byDay, byService, byTag, coverage } = statement;
  const likely = byTag.filter(({ certainty }) => certainty === 'likely');
  const tagDecimals = decimalsIn(byTag.map(({ amount }) => amount));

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
          <ProtocolTotals
            byTag={byTag}
            showAmount={(amount) => <Amount value={amount} decimals={tagDecimals} />}
          />
        </section>
      </div>

      <ServiceTable services={byService} />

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
