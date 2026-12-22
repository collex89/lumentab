import type { IndexedEvent, Transfer } from './events.js';
import type { TransactionShape } from './transaction.js';

export type PaymentType = 'x402' | 'likely_x402' | 'likely_mpp_charge' | 'mpp_session' | 'plain';

export interface Channel {
  address: string;
  funder: string;
  recipient: string;
}

export interface Payment {
  /** ID of the transfer event, unique across the network. */
  eventId: string;
  type: PaymentType;
  /** Only `withdraw` is money spent: `open` is a deposit and `refund` returns what's left. */
  sessionEvent: 'open' | 'withdraw' | 'refund' | null;
  channel: string | null;
  /** Who the payment belongs to: the channel's funder for sessions, otherwise the sender. */
  payer: string;
  from: string;
  to: string;
  amount: bigint;
  ledger: number;
  paidAt: string;
  txHash: string;
  feePayer: string;
}

/**
 * Accounts that pay the network fees for known x402 facilitators on testnet. This one belongs to
 * OpenZeppelin Channels: all of its last 800 transactions on 2026-12-22 were direct transfers
 * authorised by the payer.
 */
export const X402_FEE_PAYERS: ReadonlySet<string> = new Set([
  'GA6THKUY2XJZOBRFMEQMMEADSCQLCZ2QMQWAWMMDXBTE7SARKAXVH7TL',
]);

/** MPP challenges expire after 5 minutes by default, and the payment expires with them. */
const MPP_CHARGE_MAX_SECONDS = 300;

function classifyTransfer(transfer: Transfer, shape: TransactionShape): PaymentType {
  const direct = shape.directTransfer;
  if (!direct || direct.contract !== transfer.contract) return 'plain';

  if (shape.source !== transfer.from) {
    if (!direct.signedAuthorizers.includes(transfer.from)) return 'plain';
    return X402_FEE_PAYERS.has(shape.feePayer) ? 'x402' : 'likely_x402';
  }

  const secondsLeft =
    shape.expiresAt === null ? Infinity : shape.expiresAt - Date.parse(transfer.closedAt) / 1000;
  const looksLikeCharge =
    shape.feePayer === transfer.from && !shape.hasMemo && secondsLeft <= MPP_CHARGE_MAX_SECONDS;
  return looksLikeCharge ? 'likely_mpp_charge' : 'plain';
}

/** Finds the channel event that explains a transfer, if there is one. */
function matchSession(
  transfer: Transfer,
  events: IndexedEvent[],
  channels: ReadonlyMap<string, Channel>,
) {
  for (const event of events) {
    if (event.kind === 'transfer' || event.amount !== transfer.amount) continue;
    const channel = channels.get(event.contract);
    if (!channel) continue;
    const [from, to] =
      event.kind === 'open'
        ? [event.from, event.contract]
        : [event.contract, event.kind === 'withdraw' ? event.to : event.from];
    if (transfer.from === from && transfer.to === to) {
      return { sessionEvent: event.kind, channel: channel.address, payer: channel.funder };
    }
  }
  return null;
}

/**
 * Tags every USDC transfer in one transaction. `events` holds all of that transaction's indexed
 * events, and `channels` the confirmed channels among the contracts that emitted them.
 */
export function classifyTransaction(
  events: IndexedEvent[],
  shape: TransactionShape,
  channels: ReadonlyMap<string, Channel>,
): Payment[] {
  return events
    .filter((event) => event.kind === 'transfer')
    .map((transfer) => {
      const session = matchSession(transfer, events, channels);
      return {
        eventId: transfer.id,
        type: session ? 'mpp_session' : classifyTransfer(transfer, shape),
        sessionEvent: session?.sessionEvent ?? null,
        channel: session?.channel ?? null,
        payer: session?.payer ?? transfer.from,
        from: transfer.from,
        to: transfer.to,
        amount: transfer.amount,
        ledger: transfer.ledger,
        paidAt: transfer.closedAt,
        txHash: transfer.txHash,
        feePayer: shape.feePayer,
      };
    });
}
