import { randomBytes } from 'node:crypto';
import { stellar as chargeMethod } from '@stellar/mpp/charge/server';
import { close, stellar as channelMethod } from '@stellar/mpp/channel/server';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { Credential } from 'mppx';
import { Mppx, Store } from 'mppx/server';
import { NETWORK, requireEnv, RPC_URL, USDC_CONTRACT } from './config.js';

export const MPP_PRICE = '0.01';

type PaymentResult =
  | { status: 402; challenge: Response }
  | { status: 200; withReceipt: (response: Response) => Response };

function toWebRequest(request: FastifyRequest): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) headers.set(name, String(value));
  }
  return new Request(`http://${request.headers.host}${request.url}`, { headers });
}

async function sendResult(reply: FastifyReply, result: PaymentResult, body: object) {
  const response =
    result.status === 402 ? result.challenge : result.withReceipt(Response.json(body));
  reply.code(response.status);
  response.headers.forEach((value, name) => reply.header(name, value));
  return reply.send(await response.text());
}

/** Signs payment challenges. The API only lives as long as one script, so it isn't configured. */
const challengeSecret = () => randomBytes(32).toString('hex');

/** Seller API where each request is paid by its own on-chain USDC transfer. */
export function buildChargeApi() {
  const mppx = Mppx.create({
    secretKey: challengeSecret(),
    methods: [
      chargeMethod.charge({
        recipient: requireEnv('SELLER_PUBLIC_KEY'),
        currency: USDC_CONTRACT,
        network: NETWORK,
        rpcUrl: RPC_URL,
        store: Store.memory(),
      }),
    ],
  });
  const app = Fastify();
  app.get('/summary', async (request, reply) => {
    const result = await mppx.charge({ amount: MPP_PRICE, description: 'One summary' })(
      toWebRequest(request),
    );
    return sendResult(reply, result, { summary: 'Demo data' });
  });
  return app;
}

/** Seller API paid from a one-way channel. The seller settles once, when it closes the channel. */
export function buildSessionApi(channel: string, commitmentKey: string) {
  const mppx = Mppx.create({
    secretKey: challengeSecret(),
    methods: [
      channelMethod.channel({
        channel,
        commitmentKey,
        currency: USDC_CONTRACT,
        recipient: requireEnv('SELLER_PUBLIC_KEY'),
        network: NETWORK,
        rpcUrl: RPC_URL,
        store: Store.memory(),
      }),
    ],
  });
  let latest: { amount: bigint; signature: Uint8Array } | undefined;

  const app = Fastify();
  app.get('/tick', async (request, reply) => {
    const result = await mppx.channel({ amount: MPP_PRICE, description: 'One price tick' })(
      toWebRequest(request),
    );
    if (result.status === 200) {
      // Verified above, so this is the best commitment the seller can settle with.
      const { payload } = Credential.deserialize<{ amount: string; signature: string }>(
        request.headers.authorization!,
      );
      latest = {
        amount: BigInt(payload.amount),
        signature: Buffer.from(payload.signature, 'hex'),
      };
    }
    return sendResult(reply, result, { price: 'Demo data' });
  });

  /** Settles the latest commitment on-chain; the contract refunds the rest to the agent. */
  async function settle() {
    if (!latest) throw new Error('No payment to settle');
    const hash = await close({
      channel,
      ...latest,
      feePayer: { envelopeSigner: requireEnv('SELLER_SECRET_KEY') },
      network: NETWORK,
      rpcUrl: RPC_URL,
    });
    return { hash, amount: latest.amount };
  }

  return { app, settle };
}
