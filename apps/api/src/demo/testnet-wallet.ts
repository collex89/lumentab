import { setTimeout as sleep } from 'node:timers/promises';
import {
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  rpc,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { buildPaidApi, X402_PRICES, type PaidApiOptions } from './paid-api.js';
import { createPayingAgent } from './paying-agent.js';
import type { RunawayWallet } from './runaway.js';

export interface TestnetWalletOptions extends Omit<PaidApiOptions, 'seller'> {
  /** Funds each agent, and is also who the agents pay, so the USDC goes round. */
  sellerSecret: string;
  rpcUrl: string;
  usdcIssuer: string;
}

/** Real testnet accounts paying a real x402 API. */
export class TestnetWallet implements RunawayWallet {
  readonly #options: TestnetWalletOptions;
  readonly #seller: Keypair;
  readonly #server: rpc.Server;
  #apiUrl: Promise<string> | null = null;
  #lastFunding: Promise<unknown> = Promise.resolve();

  constructor(options: TestnetWalletOptions) {
    this.#options = options;
    this.#seller = Keypair.fromSecret(options.sellerSecret);
    this.#server = new rpc.Server(options.rpcUrl);
  }

  get service(): string {
    return this.#seller.publicKey();
  }

  async createAgent(payments: number) {
    const keypair = Keypair.random();
    const cost = (payments * Number(X402_PRICES['/quote'])).toFixed(7);
    // One at a time, because each uses the seller's next sequence number.
    const funding = this.#lastFunding.then(() => this.#fund(keypair, cost));
    this.#lastFunding = funding.catch(() => undefined);
    const [baseUrl] = await Promise.all([this.#startApi(), funding]);

    const agent = createPayingAgent(keypair.secret(), this.#options.rpcUrl);
    return { address: agent.address, pay: () => agent.buy(`${baseUrl}/quote`) };
  }

  #startApi(): Promise<string> {
    this.#apiUrl ??= buildPaidApi({ ...this.#options, seller: this.service }).listen({
      port: 0,
      host: '127.0.0.1',
    });
    return this.#apiUrl;
  }

  async #fund(agent: Keypair, amount: string): Promise<void> {
    const usdc = new Asset('USDC', this.#options.usdcIssuer);
    const source = await this.#server.getAccount(this.service);
    const transaction = new TransactionBuilder(source, {
      fee: String(Number(BASE_FEE) * 100),
      networkPassphrase: Networks.TESTNET,
    })
      // The least an account with one trustline can hold. The facilitator pays its fees.
      .addOperation(
        Operation.createAccount({ destination: agent.publicKey(), startingBalance: '1.5' }),
      )
      .addOperation(
        Operation.changeTrust({ asset: usdc, limit: amount, source: agent.publicKey() }),
      )
      .addOperation(Operation.payment({ destination: agent.publicKey(), asset: usdc, amount }))
      .setTimeout(30)
      .build();
    transaction.sign(this.#seller, agent);

    const { hash, status } = await this.#server.sendTransaction(transaction);
    if (status === 'ERROR') throw new Error(`Funding ${agent.publicKey()} was rejected`);
    for (let attempt = 0; attempt < 30; attempt++) {
      await sleep(1000);
      const result = await this.#server.getTransaction(hash);
      if (result.status === 'SUCCESS') return;
      if (result.status === 'FAILED') break;
    }
    throw new Error(`Funding ${agent.publicKey()} failed, tx ${hash}`);
  }
}
