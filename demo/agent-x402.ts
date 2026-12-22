import { requireEnv } from './config.js';
import { recordPayment } from './hashes.js';
import { buildX402Api, X402_PRICES } from './x402-api.js';
import { createPayingAgent } from './x402-client.js';

const agent = createPayingAgent();
const api = buildX402Api();
const baseUrl = await api.listen({ port: 0, host: '127.0.0.1' });
try {
  for (const [path, amount] of Object.entries(X402_PRICES)) {
    const { hash } = await agent.buy(`${baseUrl}${path}`);
    await recordPayment({
      type: 'x402',
      hash,
      amount,
      from: agent.address,
      to: requireEnv('SELLER_PUBLIC_KEY'),
      service: path,
    });
  }
} finally {
  await api.close();
}
