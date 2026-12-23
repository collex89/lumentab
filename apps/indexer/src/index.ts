import { runIndexer } from './run.js';

// `--once` stops when the indexer has caught up instead of waiting for new ledgers.
await runIndexer({ once: process.argv.includes('--once') });
