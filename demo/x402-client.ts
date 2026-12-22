import { decodePaymentResponseHeader, wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { createEd25519Signer } from '@x402/stellar';
import { ExactStellarScheme } from '@x402/stellar/exact/client';
import { NETWORK, requireEnv, RPC_URL } from './config.js';

/** An agent that pays whatever an x402 API asks for. */
export function createPayingAgent() {
  const signer = createEd25519Signer(requireEnv('AGENT_SECRET_KEY'), NETWORK);
  const client = new x402Client().register(
    NETWORK,
    new ExactStellarScheme(signer, { url: RPC_URL }),
  );
  const paidFetch = wrapFetchWithPayment(fetch, client);

  return {
    address: signer.address,
    /** Pays for a GET request and returns the answer with the payment's transaction hash. */
    async buy(url: string): Promise<{ body: Record<string, unknown>; hash: string }> {
      const response = await paidFetch(url);
      const receipt = response.headers.get('PAYMENT-RESPONSE');
      if (!response.ok || !receipt) {
        throw new Error(`GET ${url} failed with ${response.status}: ${await response.text()}`);
      }
      return {
        body: (await response.json()) as Record<string, unknown>,
        hash: decodePaymentResponseHeader(receipt).transaction,
      };
    },
  };
}
