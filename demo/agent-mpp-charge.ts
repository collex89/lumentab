import { stellar } from '@stellar/mpp/charge/client';
import { Keypair } from '@stellar/stellar-sdk';
import { Receipt } from 'mppx';
import { Mppx } from 'mppx/client';
import { requireEnv, RPC_URL } from './config.js';
import { recordPayment } from './hashes.js';
import { buildChargeApi, MPP_PRICE } from './mpp-api.js';

const agent = Keypair.fromSecret(requireEnv('AGENT_SECRET_KEY'));
const mppx = Mppx.create({
  polyfill: false,
  methods: [stellar.charge({ keypair: agent, rpcUrl: RPC_URL })],
});

const api = buildChargeApi();
const baseUrl = await api.listen({ port: 0, host: '127.0.0.1' });
try {
  const response = await mppx.fetch(`${baseUrl}/summary`);
  if (!response.ok) throw new Error(`Charge failed: ${response.status} ${await response.text()}`);
  await recordPayment({
    type: 'mpp_charge',
    hash: Receipt.fromResponse(response).reference,
    amount: MPP_PRICE,
    from: agent.publicKey(),
    to: requireEnv('SELLER_PUBLIC_KEY'),
    service: '/summary',
  });
} finally {
  await api.close();
}
