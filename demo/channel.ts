import { randomBytes } from 'node:crypto';
import {
  Address,
  Keypair,
  nativeToScVal,
  Operation,
  rpc,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { CHANNEL_WASM_HASH, NETWORK_PASSPHRASE, RPC_URL, USDC_CONTRACT } from './config.js';

/** About 8 minutes at 5 seconds a ledger: the seller's window to settle if the agent closes. */
const REFUND_WAITING_LEDGERS = 100;

/** Deploys a one-way channel, moving `deposit` from the agent into it in the same transaction. */
export async function openChannel(
  agent: Keypair,
  options: { seller: string; commitmentKey: Keypair; deposit: bigint },
): Promise<{ channel: string; hash: string }> {
  const server = new rpc.Server(RPC_URL);
  const operation = Operation.createCustomContract({
    address: Address.fromString(agent.publicKey()),
    wasmHash: Buffer.from(CHANNEL_WASM_HASH, 'hex'),
    salt: randomBytes(32),
    constructorArgs: [
      Address.fromString(USDC_CONTRACT).toScVal(),
      Address.fromString(agent.publicKey()).toScVal(),
      xdr.ScVal.scvBytes(options.commitmentKey.rawPublicKey()),
      Address.fromString(options.seller).toScVal(),
      nativeToScVal(options.deposit, { type: 'i128' }),
      nativeToScVal(REFUND_WAITING_LEDGERS, { type: 'u32' }),
    ],
  });
  const transaction = new TransactionBuilder(await server.getAccount(agent.publicKey()), {
    fee: '100000',
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(transaction);
  prepared.sign(agent);

  const sent = await server.sendTransaction(prepared);
  if (sent.status !== 'PENDING') throw new Error(`Channel open was rejected: ${sent.status}`);
  const result = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS || !result.returnValue) {
    throw new Error(`Channel open ${sent.hash} ended as ${result.status}`);
  }
  return { channel: Address.fromScVal(result.returnValue).toString(), hash: sent.hash };
}
