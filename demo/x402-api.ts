import { HTTPFacilitatorClient } from '@x402/core/server';
import { paymentMiddleware, x402ResourceServer } from '@x402/fastify';
import { ExactStellarScheme } from '@x402/stellar/exact/server';
import Fastify from 'fastify';
import { NETWORK, requireEnv } from './config.js';

/** Paid endpoints and their USDC prices. */
export const X402_PRICES = { '/quote': '0.01', '/report': '0.50' } as const;

/** Seller API whose endpoints are paid over x402 and settled by OpenZeppelin Channels. */
export function buildX402Api() {
  const headers = { Authorization: `Bearer ${requireEnv('X402_FACILITATOR_API_KEY')}` };
  const facilitator = new HTTPFacilitatorClient({
    url: requireEnv('X402_FACILITATOR_URL'),
    createAuthHeaders: async () => ({ verify: headers, settle: headers, supported: headers }),
  });
  const payTo = requireEnv('SELLER_PUBLIC_KEY');
  const accepts = (path: keyof typeof X402_PRICES) => ({
    scheme: 'exact',
    network: NETWORK,
    price: `$${X402_PRICES[path]}`,
    payTo,
  });

  const app = Fastify();
  paymentMiddleware(
    app,
    {
      'GET /quote': { accepts: accepts('/quote'), description: 'A single price quote' },
      'GET /report': { accepts: accepts('/report'), description: 'A full market report' },
    },
    new x402ResourceServer(facilitator).register(NETWORK, new ExactStellarScheme()),
  );
  app.get('/quote', async () => ({ pair: 'XLM/USDC', note: 'Demo data' }));
  app.get('/report', async () => ({ title: 'Demo market report', note: 'Demo data' }));
  return app;
}
