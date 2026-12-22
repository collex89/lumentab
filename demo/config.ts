export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
  return value;
}

export const NETWORK = 'stellar:testnet' as const;
export const NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';
export const RPC_URL = process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org';
export const HORIZON_URL = process.env.STELLAR_HORIZON_URL ?? 'https://horizon-testnet.stellar.org';
export const USDC_CONTRACT = requireEnv('USDC_CONTRACT');

/** one-way-channel build already installed on testnet by Stellar's own MPP demo. */
export const CHANNEL_WASM_HASH = 'f9b7fdf860ce427097226f45f72b336763ca55d46c967076a94eb9682d8c484b';

const UNITS_PER_USDC = 10_000_000n;

/** Converts a decimal USDC string such as "0.01" to the token's 7-decimal base units. */
export function toBaseUnits(amount: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount);
  if (!match) throw new Error(`Invalid USDC amount: ${amount}`);
  return BigInt(match[1]!) * UNITS_PER_USDC + BigInt((match[2] ?? '').padEnd(7, '0'));
}
