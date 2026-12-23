import type { Statement } from '@lumentab/api/types';
import { plural } from './format';

/** Payments that make a loop. The rule itself is in the indexer. */
const LOOP_PAYMENTS = 10;

/** Tells a visitor what the agent they released is doing. */
export function ReleasedNote({ statement: { total, loops } }: { statement: Statement }) {
  const loop = loops[0];
  return (
    <section className="released" aria-labelledby="released">
      <h2 id="released">You released this agent</h2>
      <p>
        It’s broken on purpose. It needs a price, but the API it pays never sends one, so it pays
        0.01 test USDC and asks again. LumenTab hasn’t been told that. It only sees the payments.
      </p>
      <p role="status">
        {loop && !loop.isRunning
          ? `It hit its cap and stopped after ${plural(total.payments, 'payment')}. A real one would still be paying.`
          : loop
            ? 'Caught. The warning below came from its payments alone.'
            : total.payments > 0
              ? `${plural(total.payments, 'payment')} so far. The warning appears at ${LOOP_PAYMENTS}.`
              : 'Waiting for its first payment to reach the network. This takes about 15 seconds.'}
      </p>
    </section>
  );
}
