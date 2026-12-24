/** The API's responses, shared with the web app. Amounts are USDC as decimal strings. */

export type Protocol = 'x402' | 'mpp_charge' | 'mpp_session';

/** `likely` means the transaction has the protocol's shape but carries no proof of it. */
export type Certainty = 'confirmed' | 'likely';

export interface Tag {
  protocol: Protocol;
  certainty: Certainty;
}

export interface Total {
  amount: string;
  payments: number;
}

export type TagTotal = Tag & Total;

export interface DayTotal extends Total {
  /** A UTC date, YYYY-MM-DD. */
  day: string;
  tags: TagTotal[];
}

export interface ServiceTotal extends Total {
  /** The address that was paid. Service names aren't on-chain. */
  address: string;
  tags: Tag[];
  lastPaidAt: string;
}

/** The same amount paid to the same service unusually often. */
export interface Loop {
  service: string;
  /** What each payment costs. */
  amount: string;
  payments: number;
  spent: string;
  /** What 24 hours would cost at the speed of its latest payments. */
  dailyCost: string;
  startedAt: string;
  lastPaidAt: string;
  /** Whether it paid in the last two minutes. */
  isRunning: boolean;
}

/** A loop shown away from its agent's statement. */
export interface AgentLoop extends Loop {
  agent: string;
  /** Whether it's one of our own broken agents, released to show the detection working. */
  isDemo: boolean;
}

export interface Overview {
  running: AgentLoop[];
  /** The newest finished loops, without our own demos. */
  recent: AgentLoop[];
  /** Agents that have paid, and how many of them have looped, without our own demos. */
  agents: number;
  loopingAgents: number;
  byTag: TagTotal[];
  coverage: Statement['coverage'];
  /** Whether visitors can release a demo agent. */
  canRelease: boolean;
}

export interface ReleasedAgent {
  address: string;
}

export interface StatementPayment extends Tag {
  id: string;
  paidAt: string;
  amount: string;
  service: string;
  /** The one-way channel an MPP session was paid from. */
  channel: string | null;
  txHash: string;
}

export interface PaymentPage {
  /** Newest first. */
  payments: StatementPayment[];
  /** Pass as `before` to get the next page. Null on the last page. */
  nextBefore: string | null;
}

export interface Statement extends PaymentPage {
  address: string;
  total: Total;
  /** Newest first. */
  loops: Loop[];
  firstPaidAt: string | null;
  lastPaidAt: string | null;
  /** Oldest first. Days without payments are left out. */
  byDay: DayTotal[];
  /** Largest amount first. */
  byService: ServiceTotal[];
  /** Largest amount first. */
  byTag: TagTotal[];
  /** The period LumenTab has indexed, for every agent. Null while the database is empty. */
  coverage: { from: string; to: string } | null;
}

export interface Watch {
  /** Whoever has this can turn the alert off. */
  id: string;
}
