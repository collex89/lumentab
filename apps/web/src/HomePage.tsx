import type { Overview } from '@lumentab/api/types';
import { useEffect, useState } from 'react';
import { AddressForm } from './AddressForm';
import { ApiError, fetchOverview, releaseAgent } from './api';
import { formatMinute, plural, roughUsdc } from './format';
import { LoopTable } from './LoopTable';
import { openReleased } from './navigation';
import { poll } from './poll';
import { ProtocolTotals } from './ProtocolTotals';
import { CatchingUpNote, WakingNote } from './ServerNotes';
import { WatchDemo } from './WatchDemo';

const REFRESH_MS = 10_000;
/** Until the server first answers, because it may be about to wake. */
const RETRY_MS = 2_000;

export function HomePage() {
  const overview = useOverview();
  return (
    <>
      <section className="hero">
        <h1>Catch AI agents stuck paying in a loop</h1>
        <p className="lead">
          LumenTab watches what AI agents pay for on Stellar and warns you when one keeps paying for
          the same thing. It works on any address, with nothing to install.
        </p>
        {overview ? <CatchingUpNote coverage={overview.coverage} /> : <WakingNote />}
        <Demos canRelease={overview?.canRelease ?? false} />
        <AddressForm />
      </section>
      {overview && <Activity overview={overview} />}
    </>
  );
}

function useOverview(): Overview | null {
  const [overview, setOverview] = useState<Overview | null>(null);
  useEffect(() => {
    let delay = RETRY_MS;
    return poll(async (signal) => {
      try {
        setOverview(await fetchOverview(signal));
        delay = REFRESH_MS;
      } catch {
        // The page is useful without this, so a failure only means trying again.
      }
      return delay;
    });
  }, []);
  return overview;
}

/** The recorded demo is always there. The live one needs the server awake. */
function Demos({ canRelease }: { canRelease: boolean }) {
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function release() {
    setBusy(true);
    setError(null);
    try {
      const { address } = await releaseAgent();
      openReleased(address);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'That didn’t work. Try again.');
      setBusy(false);
    }
  }

  return (
    <div className="release">
      <div className="actions">
        {canRelease && (
          <button type="button" className="release-agent" disabled={isBusy} onClick={release}>
            {isBusy ? 'Creating its wallet…' : 'Release a runaway agent'}
          </button>
        )}
        <WatchDemo />
      </div>
      {canRelease && (
        <p>
          See it work: we’ll set a broken agent loose on testnet, and you can watch it get caught.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Activity({ overview }: { overview: Overview }) {
  const { running, recent, agents, loopingAgents, byTag, coverage } = overview;
  return (
    <div className="sheet">
      <section
        className={running.length > 0 ? 'loops-now active' : 'loops-now'}
        aria-labelledby="now"
      >
        <h2 id="now">Looping now</h2>
        {running.length > 0 ? (
          <LoopTable loops={running} />
        ) : (
          <p className="section-note">No agent on testnet looks stuck right now.</p>
        )}
      </section>

      {recent.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent">Recent loops</h2>
          <p className="section-note">
            {loopingAgents} of the {plural(agents, 'agent')} we’ve seen paying looked stuck at some
            point. Some may be checking something often on purpose.
          </p>
          <LoopTable loops={recent} />
        </section>
      )}

      <section className="home-protocols" aria-labelledby="protocols">
        <h2 id="protocols">What agents have paid, USDC</h2>
        <ProtocolTotals
          byTag={byTag}
          showAmount={(amount) => <span className="amount">{roughUsdc(amount)}</span>}
        />
      </section>

      {coverage && (
        <footer>
          Counting testnet USDC payments from {formatMinute(coverage.from)} to{' '}
          {formatMinute(coverage.to)} UTC.
        </footer>
      )}
    </div>
  );
}
