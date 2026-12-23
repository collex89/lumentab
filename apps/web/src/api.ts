import type { Overview, PaymentPage, ReleasedAgent, Statement, Watch } from '@lumentab/api/types';

const agentUrl = (address: string) => `/api/agents/${encodeURIComponent(address)}`;

export const csvUrl = (address: string) => `${agentUrl(address)}/statement.csv`;

export const fetchOverview = (signal: AbortSignal) =>
  request<Overview>('/api/overview', { signal });

export const releaseAgent = () => request<ReleasedAgent>('/api/demo/agents', { method: 'POST' });

export const fetchStatement = (address: string, signal: AbortSignal) =>
  request<Statement>(`${agentUrl(address)}/statement`, { signal });

export const fetchPayments = (address: string, before: string) =>
  request<PaymentPage>(`${agentUrl(address)}/payments?before=${encodeURIComponent(before)}`);

export const addWatch = (address: string, webhookUrl: string) =>
  request<Watch>(`${agentUrl(address)}/watches`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ webhookUrl }),
  });

/** Turning off an alert that is already off is fine. */
export const removeWatch = (id: string) =>
  request<null>(`/api/watches/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    },
  );

/** An error whose message is written for the person reading the page. */
export class ApiError extends Error {
  readonly canRetry: boolean;
  readonly status: number | null;

  constructor(message: string, canRetry: boolean, status: number | null = null) {
    super(message);
    this.canRetry = canRetry;
    this.status = status;
  }
}

async function request<Body>(url: string, options: RequestInit = {}): Promise<Body> {
  let response: Response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError('LumenTab could not be reached. Check your connection.', true);
  }
  if (response.status === 204) return null as Body;
  if (response.ok) return (await response.json()) as Body;
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  throw new ApiError(
    body?.error ?? 'LumenTab is not responding right now. Try again shortly.',
    response.status >= 500,
    response.status,
  );
}
