import { Horizon } from '@stellar/stellar-sdk';

const horizon = new Horizon.Server(
  process.env.STELLAR_HORIZON_URL ?? 'https://horizon-testnet.stellar.org',
);

for (const name of ['AGENT_PUBLIC_KEY', 'SELLER_PUBLIC_KEY']) {
  const address = process.env[name];
  if (!address) throw new Error(`${name} is not set. Copy .env.example to .env first.`);
  const { balances } = await horizon.loadAccount(address);
  console.log(`${name} ${address}`);
  for (const line of balances) {
    const asset =
      'asset_code' in line ? `${line.asset_code}:${line.asset_issuer}` : line.asset_type;
    console.log(`  ${line.balance} ${asset}`);
  }
}
