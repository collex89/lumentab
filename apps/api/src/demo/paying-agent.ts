import { decodePaymentResponseHeader, wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { createEd25519Signer } from '@x402/stellar';
import { ExactStellarScheme } from '@x402/stellar/exact/client';
import { NETWORK } from './paid-api.js';

/** An agent that pays whatever an x402 API asks for. */
export function createPayingAgent(secretKey: string, rpcUrl: string) {
  const signer = createEd25519Signer(secretKey, NETWORK);
  const client = new x402Client().register(
    NETWORK,
    new ExactStellarScheme(signer, { url: rpcUrl }),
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
