/**
 * Calls `load` over and over, waiting between calls for as many milliseconds as it returns, or
 * stopping if it returns null. Pauses while the tab is hidden. Returns a function that ends it.
 */
export function poll(load: (signal: AbortSignal) => Promise<number | null>): () => void {
  const request = new AbortController();
  let timer: number;

  async function run() {
    const delay = await load(request.signal);
    if (delay !== null) schedule(delay);
  }

  function schedule(delay: number) {
    if (request.signal.aborted) return;
    timer = window.setTimeout(() => (document.hidden ? schedule(delay) : void run()), delay);
  }

  void run();
  return () => {
    request.abort();
    window.clearTimeout(timer);
  };
}
