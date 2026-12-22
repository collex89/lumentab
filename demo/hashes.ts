import { readFile, writeFile } from 'node:fs/promises';

const FILE = new URL('./hashes.json', import.meta.url);

interface PaymentBase {
  hash: string;
  /** USDC as a decimal string. */
  amount: string;
  from: string;
  to: string;
}

export type RecordedPayment =
  | (PaymentBase & { type: 'x402' | 'mpp_charge'; service: string })
  | (PaymentBase & {
      type: 'mpp_session';
      /** `open` moves the deposit into the channel; `close` pays the seller from it. */
      event: 'open' | 'close';
      channel: string;
      service: string;
    });

interface HashFile {
  network: 'testnet';
  payments: RecordedPayment[];
}

export async function readHashes(): Promise<HashFile> {
  return JSON.parse(await readFile(FILE, 'utf8')) as HashFile;
}

export async function recordPayment(payment: RecordedPayment): Promise<void> {
  const file = await readHashes();
  file.payments.push(payment);
  await writeFile(FILE, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`${payment.type}: ${payment.amount} USDC, tx ${payment.hash}`);
}
