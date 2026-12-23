import type { AgentLoop, Overview } from '@lumentab/api/types';
import { useEffect, useState } from 'react';
import { AddressForm } from './AddressForm';
import { ApiError, fetchOverview, releaseAgent } from './api';
import { formatMinute, plural, roughUsdc, shortAddress, usdc } from './format';
import { CatchingUpNote, WakingNote } from './ServerNotes';
import { InternalLink } from './InternalLink';
import { agentPath, openReleased } from './navigation';
import { describeTag, TagLabel } from './tags';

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
        {overview?.canRelease && <ReleaseButton />}
        <AddressForm />
      </section>
      {overview && <Activity overview={overview} />}
    </>
  );
}

function useOverview(): Overview | null {
  const [overview, setOverview] = useState<Overview | null>(null);
  useEffect(() => {
    const request = new AbortController();
    let timer: number;
    let delay = RETRY_MS;
    const load = async () => {
      if (!document.hidden) {
        // The page is useful without this, so a failure only means trying again.
        await fetchOverview(request.signal).then(
          (next) => {
            setOverview(next);
            delay = REFRESH_MS;
          },
          () => undefined,
        );
      }
      if (!request.signal.aborted) timer = window.setTimeout(load, delay);
    };
    void load();
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, []);
  return overview;
}

function ReleaseButton() {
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
      <button type="button" disabled={isBusy} onClick={release}>
        {isBusy ? 'Creating its wallet…' : 'Release a runaway agent'}
      </button>
      <p>
        See it work: we’ll set a broken agent loose on testnet, and you can watch it get caught.
      </p>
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
        <ul className="protocols">
          {byTag.map((tag) => (
            <li key={`${tag.certainty} ${tag.protocol}`}>
              <TagLabel tag={tag} />
              <span className="amount">{roughUsdc(tag.amount)}</span>
              <p>
                {plural(tag.payments, 'payment')}. {describeTag(tag)?.reason}
              </p>
            </li>
          ))}
        </ul>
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

function LoopTable({ loops }: { loops: AgentLoop[] }) {
  return (
    <table role="table">
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">Agent</th>
          <th role="columnheader">Payments</th>
          <th role="columnheader">Started (UTC)</th>
          <th role="columnheader" className="number">
            Spent, USDC
          </th>
          <th role="columnheader" className="number">
            24 hours at that speed
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {loops.map((loop) => (
          <tr key={`${loop.agent} ${loop.service} ${loop.amount} ${loop.startedAt}`} role="row">
            <td role="cell" className="cell-service">
              <InternalLink href={agentPath(loop.agent)} className="address">
                {shortAddress(loop.agent)}
              </InternalLink>
              {loop.isDemo && <span className="demo-mark">Our demo</span>}
            </td>
            <td role="cell" className="cell-tag">
              {loop.payments} × {usdc(loop.amount)}
            </td>
            <td role="cell" className="cell-time">
              {formatMinute(loop.startedAt)}
            </td>
            <td role="cell" className="cell-count number">
              {usdc(loop.spent)}
              <span className="narrow-only"> USDC spent</span>
            </td>
            <td role="cell" className="cell-amount number">
              {roughUsdc(loop.dailyCost)}
              <span className="narrow-only"> USDC a day</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
