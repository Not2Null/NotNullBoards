import type { ApiErrorBody } from './types';

/** The server answered with an error. `code` is from the contract, e.g. TASK_STALE. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string> | undefined;
  readonly current: unknown;

  constructor(status: number, body: ApiErrorBody | null) {
    const err = body?.error;
    super(err?.message ?? `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = err?.code ?? (status === 401 ? 'UNAUTHENTICATED' : status === 404 ? 'NOT_FOUND' : 'ERROR');
    this.fields = err?.fields;
    this.current = err?.current;
  }
}

/** No answer at all: offline, the API is down, or the request was aborted by the network. */
export class NetworkError extends Error {
  constructor() {
    super('Could not reach the server');
    this.name = 'NetworkError';
  }
}

export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export type RequestOptions = {
  method?: Method;
  body?: unknown;
  /** Sent as X-Mutation-Id so the server runs the change once and echoes the id in events. */
  mutationId?: string;
  query?: Record<string, string | number | undefined>;
  signal?: AbortSignal;
};

/**
 * One place for every call to the API. Same origin, cookies included. Every state-changing request
 * sends a JSON content type, and a body of {} when there is none, as the server expects.
 */
export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  let url = `/api${path}`;
  if (opts.query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const s = qs.toString();
    if (s) url += `?${s}`;
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  const init: RequestInit = { method, credentials: 'same-origin', headers, cache: 'no-store', signal: opts.signal };
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body ?? {});
  }
  if (opts.mutationId) headers['X-Mutation-Id'] = opts.mutationId;

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new NetworkError();
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // A proxy or crashed server answered with HTML. Treat it as unreachable, not as a valid reply.
      if (res.ok) throw new NetworkError();
    }
  }
  if (!res.ok) throw new ApiError(res.status, data as ApiErrorBody | null);
  return data as T;
}

/** Plain-language message for any error an action can produce. */
export function describeError(err: unknown): string {
  if (err instanceof NetworkError) return "You're offline or the server can't be reached. Nothing was saved.";
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'UNAUTHENTICATED':
        return 'Your session has ended. Sign in again to continue.';
      case 'FORBIDDEN':
        return "Your role doesn't allow that change.";
      case 'NOT_FOUND':
        return 'That item no longer exists. It may have been removed.';
      case 'VALIDATION':
        return 'Check the highlighted fields and try again.';
      case 'RATE_LIMITED':
        return 'Too many attempts. Wait a minute and try again.';
      default:
        return err.message || 'Something went wrong. Try again.';
    }
  }
  return 'Something went wrong. Try again.';
}
