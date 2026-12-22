import { decodePaymentResponseHeader, wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { createEd25519Signer } from '@x402/stellar';
import { ExactStellarScheme } from '@x402/stellar/exact/client';
import { NETWORK, requireEnv, RPC_URL } from './config.js';
import { recordPayment } from './hashes.js';
import { buildX402Api, X402_PRICES } from './x402-api.js';

const signer = createEd25519Signer(requireEnv('AGENT_SECRET_KEY'), NETWORK);
const client = new x402Client().register(NETWORK, new ExactStellarScheme(signer, { url: RPC_URL }));
const paidFetch = wrapFetchWithPayment(fetch, client);

const api = buildX402Api();
const baseUrl = await api.listen({ port: 0, host: '127.0.0.1' });
try {
  for (const [path, amount] of Object.entries(X402_PRICES)) {
    const response = await paidFetch(`${baseUrl}${path}`);
    const receipt = response.headers.get('PAYMENT-RESPONSE');
    if (!response.ok || !receipt) {
      throw new Error(`GET ${path} failed with ${response.status}: ${await response.text()}`);
    }
    await recordPayment({
      type: 'x402',
      hash: decodePaymentResponseHeader(receipt).transaction,
      amount,
      from: signer.address,
      to: requireEnv('SELLER_PUBLIC_KEY'),
      service: path,
    });
  }
} finally {
  await api.close();
}
