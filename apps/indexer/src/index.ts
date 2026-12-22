import { rpc } from '@stellar/stellar-sdk';

// Session 3 replaces this check with the getEvents worker.
const rpcUrl = process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const health = await new rpc.Server(rpcUrl).getHealth();
console.log(
  `RPC ${health.status}: ledgers ${health.oldestLedger} to ${health.latestLedger} available`,
);
