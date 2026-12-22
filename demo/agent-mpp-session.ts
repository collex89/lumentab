import { stellar } from '@stellar/mpp/channel/client';
import { Keypair } from '@stellar/stellar-sdk';
import { Store } from 'mppx';
import { Mppx } from 'mppx/client';
import { openChannel } from './channel.js';
import { NETWORK, requireEnv, RPC_URL, toBaseUnits } from './config.js';
import { recordPayment } from './hashes.js';
import { buildSessionApi, MPP_PRICE } from './mpp-api.js';

const DEPOSIT = '0.10';
const PAYMENTS = 5;
const SERVICE = '/tick';

const agent = Keypair.fromSecret(requireEnv('AGENT_SECRET_KEY'));
const seller = requireEnv('SELLER_PUBLIC_KEY');
// Signs commitments for this channel only, so it can't spend anything beyond the deposit.
const commitmentKey = Keypair.random();

const { channel, hash } = await openChannel(agent, {
  seller,
  commitmentKey,
  deposit: toBaseUnits(DEPOSIT),
});
console.log(`Channel ${channel}`);
const session = { type: 'mpp_session', channel, service: SERVICE } as const;
await recordPayment({
  ...session,
  event: 'open',
  hash,
  amount: DEPOSIT,
  from: agent.publicKey(),
  to: channel,
});

const mppx = Mppx.create({
  polyfill: false,
  methods: [
    stellar.channel({
      commitmentKey,
      allowedChannels: [channel],
      network: NETWORK,
      rpcUrl: RPC_URL,
      store: Store.memory(),
    }),
  ],
});

const { app, settle } = buildSessionApi(channel, commitmentKey.publicKey());
const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
try {
  for (let count = 1; count <= PAYMENTS; count++) {
    const response = await mppx.fetch(`${baseUrl}${SERVICE}`);
    if (!response.ok) {
      throw new Error(`Payment ${count} failed: ${response.status} ${await response.text()}`);
    }
    console.log(`Off-chain payment ${count} of ${PAYMENTS}: ${MPP_PRICE} USDC`);
  }
  const settled = await settle();
  await recordPayment({
    ...session,
    event: 'close',
    hash: settled.hash,
    amount: (Number(settled.amount) / 1e7).toFixed(2),
    from: channel,
    to: seller,
  });
} finally {
  await app.close();
}
