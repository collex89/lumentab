import { useSyncExternalStore } from 'react';

const NAVIGATED = 'lumentab:navigated';

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener(NAVIGATED, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(NAVIGATED, onChange);
  };
}

export const usePath = () => useSyncExternalStore(subscribe, () => window.location.pathname);

export function navigate(path: string, state: object | null = null) {
  window.history.pushState(state, '', path);
  window.dispatchEvent(new Event(NAVIGATED));
  window.scrollTo(0, 0);
}

export const HOW_IT_WORKS = '/how-it-works';

export const agentPath = (address: string) => `/agents/${encodeURIComponent(address)}`;

/**
 * Opens the statement of an agent this visitor has just released. That is kept in the browser's
 * history, not in the URL, so a link can't claim that somebody else's agent is our demo.
 */
export const openReleased = (address: string) => navigate(agentPath(address), { released: true });

export const isReleased = () =>
  (window.history.state as { released?: boolean } | null)?.released === true;

/** The address in an /agents/:address path, or null on any other page. */
export function addressFromPath(path: string): string | null {
  const match = /^\/agents\/([^/]+)\/?$/.exec(path);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1]!;
  }
}
