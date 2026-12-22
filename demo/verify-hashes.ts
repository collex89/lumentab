import { Horizon } from '@stellar/stellar-sdk';
import { HORIZON_URL } from './config.js';
import { readHashes } from './hashes.js';

/** Checks that every recorded payment succeeded on-chain and moved the amount we wrote down. */
const horizon = new Horizon.Server(HORIZON_URL);
const { payments } = await readHashes();

const results = await Promise.all(
  payments.map(async ({ type, hash, amount, from, to }) => {
    const [transaction, effects] = await Promise.all([
      horizon.transactions().transaction(hash).call(),
      horizon.operations().forTransaction(hash).call(),
    ]);
    const changes = effects.records.flatMap((operation) =>
      operation.type === 'invoke_host_function' ? operation.asset_balance_changes : [],
    );
    const moved = changes.some(
      (change) =>
        change.from === from && change.to === to && Number(change.amount) === Number(amount),
    );
    const ok = transaction.successful && moved;
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${type} ${amount} USDC ledger ${transaction.ledger_attr} ${hash}`,
    );
    return ok;
  }),
);

if (results.length === 0 || results.includes(false)) process.exitCode = 1;
