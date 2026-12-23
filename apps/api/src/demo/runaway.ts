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

/** Enough to cross the loop rule's 10 payments and be seen still paying after it's caught. */
export const MAX_PAYMENTS = 15;
/** The agent asks again without waiting for an answer, so it's caught in under a minute. */
const PARALLEL = 3;
const MAX_FAILURES = 5;
const MAX_RUNNING = 3;
const MAX_PER_DAY = 300;
const DAY_MS = 86_400_000;

/** The parts that touch the network. */
export interface RunawayWallet {
  /** Creates an account holding exactly `payments` payments' worth of USDC. */
  createAgent(payments: number): Promise<{ address: string; pay(): Promise<unknown> }>;
}

export class TooManyAgentsError extends Error {}

/**
 * Releases deliberately broken agents: each asks a paid API for a price that never comes, so it
 * pays and asks again. A new account each time keeps every statement clean, and holding no more
 * than its cap means it can't overspend whatever goes wrong here.
 */
export class RunawayAgents {
  readonly #wallet: RunawayWallet;
  readonly #log: (message: string) => void;
  #running = 0;
  #released: number[] = [];

  constructor(wallet: RunawayWallet, log: (message: string) => void = console.log) {
    this.#wallet = wallet;
    this.#log = log;
  }

  /** Returns the new agent's address once it exists. It keeps paying after that. */
  async release(): Promise<string> {
    const now = Date.now();
    this.#released = this.#released.filter((time) => time > now - DAY_MS);
    if (this.#running >= MAX_RUNNING) {
      throw new TooManyAgentsError(
        'Other visitors’ agents are still running. Try again in a minute.',
      );
    }
    if (this.#released.length >= MAX_PER_DAY) {
      throw new TooManyAgentsError('That’s all the agents for today. Try again tomorrow.');
    }
    this.#running++;
    this.#released.push(now);
    try {
      const agent = await this.#wallet.createAgent(MAX_PAYMENTS);
      void this.#run(agent).finally(() => this.#running--);
      return agent.address;
    } catch (error) {
      this.#running--;
      throw error;
    }
  }

  async #run({ address, pay }: { address: string; pay(): Promise<unknown> }): Promise<void> {
    let started = 0;
    let paid = 0;
    let failures = 0;
    const keepPaying = async () => {
      while (started < MAX_PAYMENTS && failures < MAX_FAILURES) {
        started++;
        try {
          await pay();
          paid++;
        } catch (error) {
          failures++;
          started--;
          this.#log(`Runaway agent ${address} could not pay: ${String(error).slice(0, 300)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, keepPaying));
    this.#log(`Runaway agent ${address} stopped after ${paid} payments`);
  }
}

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
