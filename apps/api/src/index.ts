import { buildApp, type AppOptions } from './app.js';
import { Database } from './database.js';
import { RunawayAgents } from './demo/runaway.js';
import { TestnetWallet } from './demo/testnet-wallet.js';

const { env } = process;
if (!env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
}

/** The home page's button needs a funded seller account and a facilitator. Both are optional. */
function buildDemo(): AppOptions['demo'] {
  const { SELLER_SECRET_KEY, X402_FACILITATOR_API_KEY, X402_FACILITATOR_URL, USDC_ISSUER } = env;
  if (
    !SELLER_SECRET_KEY ||
    !X402_FACILITATOR_API_KEY ||
    !X402_FACILITATOR_URL ||
    !USDC_ISSUER ||
    !env.STELLAR_RPC_URL
  ) {
    return undefined;
  }
  const wallet = new TestnetWallet({
    sellerSecret: SELLER_SECRET_KEY,
    facilitatorUrl: X402_FACILITATOR_URL,
    facilitatorKey: X402_FACILITATOR_API_KEY,
    rpcUrl: env.STELLAR_RPC_URL,
    usdcIssuer: USDC_ISSUER,
  });
  return { agents: new RunawayAgents(wallet), service: wallet.service };
}

const database = new Database(env.DATABASE_URL);
const app = buildApp({
  database,
  logger: true,
  allowLocalWebhooks: env.ALLOW_LOCAL_WEBHOOKS === 'true',
  trustProxy: env.TRUST_PROXY === 'true',
  demo: buildDemo(),
});
await app.listen({ port: Number(env.PORT ?? 3001), host: '0.0.0.0' });

// Hosting one service is simpler than two. If the indexer can't start, this fails as a whole, so
// the host restarts it rather than serving statements that never change.
if (env.RUN_INDEXER === 'true') {
  const { runIndexer } = await import('@lumentab/indexer');
  await runIndexer();
  await app.close();
  await database.close();
}
