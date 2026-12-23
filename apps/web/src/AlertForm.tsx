import { useState, type FormEvent } from 'react';
import { addWatch, ApiError, removeWatch } from './api';

/** The alert set up from this browser. Only its ID is kept, because a webhook URL is a secret. */
interface SavedWatch {
  id: string;
  host: string;
}

const storageKey = (address: string) => `lumentab:watch:${address}`;

function readSaved(address: string): SavedWatch | null {
  try {
    return JSON.parse(localStorage.getItem(storageKey(address)) ?? 'null') as SavedWatch | null;
  } catch {
    return null;
  }
}

function save(address: string, watch: SavedWatch | null) {
  try {
    if (watch) localStorage.setItem(storageKey(address), JSON.stringify(watch));
    else localStorage.removeItem(storageKey(address));
  } catch {
    // Storage can be blocked. The alert still works; this browser just won't remember it.
  }
}

/** Sends the loop messages for an agent to a webhook. */
export function AlertForm({ address }: { address: string }) {
  const [watch, setWatch] = useState(() => readSaved(address));
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function update(change: () => Promise<SavedWatch | null>) {
    setBusy(true);
    setError(null);
    try {
      const next = await change();
      save(address, next);
      setWatch(next);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'That didn’t work. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function turnOn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get('webhook')).trim();
    void update(async () => {
      const { id } = await addWatch(address, url);
      return { id, host: new URL(url).host };
    });
  }

  function turnOff() {
    void update(async () => {
      await removeWatch(watch!.id);
      return null;
    });
  }

  return (
    <section className="alerts" aria-labelledby="alerts">
      <h2 id="alerts">Loop alerts</h2>
      <p>
        Get one message when this agent looks stuck in a loop, and one when it stops. Works with
        Discord, Slack or any webhook.
      </p>
      {watch ? (
        <p className="watching" role="status">
          Alerts go to {watch.host}.
          <button type="button" disabled={isBusy} onClick={turnOff}>
            Turn off
          </button>
        </p>
      ) : (
        <form onSubmit={turnOn}>
          <label htmlFor="webhook">Webhook URL</label>
          <input
            id="webhook"
            name="webhook"
            type="url"
            placeholder="https://"
            autoComplete="off"
            maxLength={500}
            required
          />
          <button type="submit" disabled={isBusy}>
            Turn on alerts
          </button>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
