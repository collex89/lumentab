/** The rules that the indexer and the API both have to agree on. */

/**
 * An agent is looping when it makes this many payments of the same amount to the same service
 * within the window. In the week to 22 December 2026, 17 of 1,712 testnet agents did.
 */
export const LOOP_PAYMENTS = 10;
export const LOOP_WINDOW_MINUTES = 10;

/** SQL for a payment that is money spent. In a session, only the seller's withdrawal is. */
export const IS_SPENDING = `(type <> 'plain' and (session_event is null or session_event = 'withdraw'))`;

/** SQL for a loop whose agent is still paying. */
export const IS_RUNNING = `(last_paid_at > now() - interval '2 minutes')`;
