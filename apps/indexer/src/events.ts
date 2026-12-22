import { scValToNative, xdr, type rpc } from '@stellar/stellar-sdk';

interface EventBase {
  id: string;
  /** Contract that emitted the event. */
  contract: string;
  txHash: string;
  ledger: number;
  closedAt: string;
}

export type Transfer = EventBase & { kind: 'transfer'; from: string; to: string; amount: bigint };
export type ChannelOpen = EventBase & {
  kind: 'open';
  from: string;
  to: string;
  token: string;
  amount: bigint;
};
export type ChannelWithdraw = EventBase & { kind: 'withdraw'; to: string; amount: bigint };
export type ChannelRefund = EventBase & { kind: 'refund'; from: string; amount: bigint };
export type IndexedEvent = Transfer | ChannelOpen | ChannelWithdraw | ChannelRefund;

const topic = (name: string) => xdr.ScVal.scvSymbol(name).toXDR('base64');

/** RPC filters for USDC transfers and one-way-channel events, whichever contract emits them. */
export function eventFilters(usdcContract: string): rpc.Api.EventFilter[] {
  return [
    { type: 'contract', contractIds: [usdcContract], topics: [[topic('transfer'), '**']] },
    { type: 'contract', topics: [[topic('open')], [topic('withdraw')], [topic('refund')]] },
  ];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * Decodes an event, or returns null when it isn't one we index. Any contract can emit an event
 * named `open` or `withdraw`, so the payload has to have the fields a channel uses.
 */
export function decodeEvent(event: rpc.Api.EventResponse): IndexedEvent | null {
  if (!event.contractId) return null;
  const base = {
    id: event.id,
    contract: event.contractId.contractId(),
    txHash: event.txHash,
    ledger: event.ledger,
    closedAt: event.ledgerClosedAt,
  };
  const [name, from, to] = event.topic.map((value) => scValToNative(value) as unknown);
  const data = scValToNative(event.value) as unknown;

  if (name === 'transfer') {
    // Transfers to a muxed address carry a map with the amount and the muxed ID.
    const amount = isRecord(data) ? data.amount : data;
    if (typeof from !== 'string' || typeof to !== 'string' || typeof amount !== 'bigint') {
      return null;
    }
    return { ...base, kind: 'transfer', from, to, amount };
  }

  if (!isRecord(data) || typeof data.amount !== 'bigint') return null;
  const { amount } = data;
  if (
    name === 'open' &&
    typeof data.from === 'string' &&
    typeof data.to === 'string' &&
    typeof data.token === 'string' &&
    'commitment_key' in data &&
    'refund_waiting_period' in data
  ) {
    return { ...base, kind: 'open', from: data.from, to: data.to, token: data.token, amount };
  }
  if (name === 'withdraw' && typeof data.to === 'string') {
    return { ...base, kind: 'withdraw', to: data.to, amount };
  }
  if (name === 'refund' && typeof data.from === 'string') {
    return { ...base, kind: 'refund', from: data.from, amount };
  }
  return null;
}
