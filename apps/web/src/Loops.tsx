import type { Loop } from '@lumentab/api/types';
import { duration, formatMinute, plural, roughUsdc, usdc } from './format';
import { ServiceLink } from './ServiceLink';

const PAST_LOOPS_SHOWN = 5;

/** A loud warning for each loop still paying, and a quiet record of the ones that stopped. */
export function Loops({ loops }: { loops: Loop[] }) {
  const running = loops.filter(({ isRunning }) => isRunning);
  const past = loops.filter(({ isRunning }) => !isRunning);
  return (
    <>
      {running.map((loop) => (
        <section key={loopKey(loop)} className="loop-alarm">
          <LoopIcon />
          <div>
            <h2>
              <span role="alert">This agent looks stuck in a loop</span>
            </h2>
            <p>
              It has paid <ServiceLink address={loop.service} /> {usdc(loop.amount)} USDC{' '}
              {loop.payments} times in {duration(loop.startedAt, loop.lastPaidAt)}, and it’s still
              paying. That’s {usdc(loop.spent)} USDC so far.
            </p>
            <p className="cost">
              At this speed, 24 hours will cost {roughUsdc(loop.dailyCost)} USDC.
            </p>
            <p className="loop-note">
              An agent that checks something often on purpose can look the same. If this isn’t
              expected, stop the agent.
            </p>
          </div>
        </section>
      ))}
      {past.length > 0 && (
        <section className="past-loops" aria-labelledby="past-loops">
          <h2 id="past-loops">
            This agent looked stuck in a loop {past.length === 1 ? 'once' : `${past.length} times`}
          </h2>
          <ul>
            {past.slice(0, PAST_LOOPS_SHOWN).map((loop) => (
              <li key={loopKey(loop)}>
                {formatMinute(loop.startedAt)} UTC: {plural(loop.payments, 'payment')} of{' '}
                {usdc(loop.amount)} USDC to <ServiceLink address={loop.service} /> in{' '}
                {duration(loop.startedAt, loop.lastPaidAt)}, {usdc(loop.spent)} USDC in total. 24
                hours at that speed would have cost {roughUsdc(loop.dailyCost)} USDC.
              </li>
            ))}
          </ul>
          <p className="loop-note">
            {past.length > PAST_LOOPS_SHOWN && `Showing the latest ${PAST_LOOPS_SHOWN}. `}
            We flag 10 payments of the same amount to the same service within 10 minutes. An agent
            that checks something often on purpose can look the same.
          </p>
        </section>
      )}
    </>
  );
}

const loopKey = (loop: Loop) => `${loop.service} ${loop.amount} ${loop.startedAt}`;

function LoopIcon() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path d="M20 11a8 8 0 0 0-14.3-4.2L4 9M4 4v5h5M4 13a8 8 0 0 0 14.3 4.2L20 15M20 20v-5h-5" />
    </svg>
  );
}
