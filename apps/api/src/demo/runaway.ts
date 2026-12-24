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
