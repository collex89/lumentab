import { HTTPFacilitatorClient } from '@x402/core/server';
import { paymentMiddleware, x402ResourceServer } from '@x402/fastify';
import { ExactStellarScheme } from '@x402/stellar/exact/server';
import Fastify from 'fastify';

export const NETWORK = 'stellar:testnet' as const;

/** Paid endpoints and their USDC prices. */
export const X402_PRICES = { '/quote': '0.01', '/report': '0.50' } as const;

export interface PaidApiOptions {
  /** The address that gets paid. */
  seller: string;
  facilitatorUrl: string;
  facilitatorKey: string;
}

/** Seller API whose endpoints are paid over x402 and settled by OpenZeppelin Channels. */
export function buildPaidApi({ seller, facilitatorUrl, facilitatorKey }: PaidApiOptions) {
  const headers = { Authorization: `Bearer ${facilitatorKey}` };
  const facilitator = new HTTPFacilitatorClient({
    url: facilitatorUrl,
    createAuthHeaders: async () => ({ verify: headers, settle: headers, supported: headers }),
  });
  const accepts = (path: keyof typeof X402_PRICES) => ({
    scheme: 'exact',
    network: NETWORK,
    price: `$${X402_PRICES[path]}`,
    payTo: seller,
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
