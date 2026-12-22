import type { PaymentPage, Statement } from '@lumentab/api/types';

const agentUrl = (address: string) => `/api/agents/${encodeURIComponent(address)}`;

export const csvUrl = (address: string) => `${agentUrl(address)}/statement.csv`;

export const fetchStatement = (address: string, signal: AbortSignal) =>
  getJson<Statement>(`${agentUrl(address)}/statement`, signal);

export const fetchPayments = (address: string, before: string) =>
  getJson<PaymentPage>(`${agentUrl(address)}/payments?before=${encodeURIComponent(before)}`);

/** An error whose message is written for the person reading the page. */
export class ApiError extends Error {
  readonly canRetry: boolean;

  constructor(message: string, canRetry: boolean) {
    super(message);
    this.canRetry = canRetry;
  }
}

async function getJson<Body>(url: string, signal?: AbortSignal): Promise<Body> {
  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('LumenTab could not be reached. Check your connection.', true);
  }
  if (response.ok) return (await response.json()) as Body;
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  throw new ApiError(
    body?.error ?? 'LumenTab is not responding right now. Try again shortly.',
    response.status >= 500,
  );
}
