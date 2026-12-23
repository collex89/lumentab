import { buildPaidApi } from '@lumentab/api/demo/paid-api';
import { createPayingAgent } from '@lumentab/api/demo/paying-agent';
import { requireEnv, RPC_URL } from './config.js';

/** The demo agent, paying from the account in .env. */
export const createDemoAgent = () => createPayingAgent(requireEnv('AGENT_SECRET_KEY'), RPC_URL);

/** The paid API the demo agent buys from. */
export const buildDemoApi = () =>
  buildPaidApi({
    seller: requireEnv('SELLER_PUBLIC_KEY'),
    facilitatorUrl: requireEnv('X402_FACILITATOR_URL'),
    facilitatorKey: requireEnv('X402_FACILITATOR_API_KEY'),
  });
