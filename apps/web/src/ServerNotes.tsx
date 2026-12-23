import type { Statement } from '@lumentab/api/types';
import { useEffect, useState } from 'react';
import { formatMinute } from './format';

const SLOW_MS = 3_000;
const BEHIND_MS = 3 * 60_000;

/** Explains a long first wait. Shows nothing if the server answers quickly. */
export function WakingNote() {
  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p className="server-note" role="status">
      {isSlow && 'Waking the server up. It sleeps when nobody is here, so this can take a minute.'}
    </p>
  );
}

/** Says so when the newest payments are still missing, such as just after the server wakes. */
export function CatchingUpNote({ coverage }: { coverage: Statement['coverage'] }) {
  // The page refreshes every few seconds, so reading the clock while rendering is accurate enough.

  if (!coverage || Date.now() - Date.parse(coverage.to) < BEHIND_MS) return null;
  return (
    <p className="server-note" role="status">
      LumenTab is catching up on payments it missed while asleep. It has read up to{' '}
      {formatMinute(coverage.to)} UTC, and new loops show once it’s done.
    </p>
  );
}
