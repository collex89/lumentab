/**
 * Starts the built server and waits for it to answer. The tests run the source, so they can't see
 * a bundle that crashes as it loads.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = '3999';
const TIMEOUT_MS = 30_000;

const server = spawn(
  process.execPath,
  [fileURLToPath(new URL('../dist/server.js', import.meta.url))],
  {
    // Nothing connects to the database until a request needs it, and /health doesn't.
    env: { ...process.env, PORT, DATABASE_URL: 'postgres://localhost:1/none', RUN_INDEXER: '' },
    stdio: ['ignore', 'ignore', 'inherit'],
  },
);

async function isHealthy() {
  const deadline = Date.now() + TIMEOUT_MS;
  while (server.exitCode === null && Date.now() < deadline) {
    const response = await fetch(`http://127.0.0.1:${PORT}/health`).catch(() => null);
    if (response?.ok) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

const healthy = await isHealthy();
server.kill();
console.log(healthy ? 'The built server starts.' : 'The built server did not start.');
process.exitCode = healthy ? 0 : 1;
