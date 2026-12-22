import { newId } from './ids';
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

/** No answer from the API: offline, the API is down, or the connection was cut. A change may still have been saved. */
export class NetworkError extends Error {
  readonly change: boolean;

  constructor(change: boolean) {
    super('Could not reach the server');
    this.name = 'NetworkError';
    this.change = change;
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
    throw new NetworkError(method !== 'GET');
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text().catch(() => {
    throw new NetworkError(method !== 'GET');
  });
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // The web server or a proxy answered in the API's place, so the API itself can't be reached.
      if (res.ok || res.status >= 500) throw new NetworkError(method !== 'GET');
    }
  }
  if (!res.ok) throw new ApiError(res.status, data as ApiErrorBody | null);
  return data as T;
}

const unanswered = new Map<string, string>();
const keyOf = (path: string, body: unknown) => JSON.stringify([path, body]);

/** The mutation id for making something new: the one from last time if the same request got no answer. */
export function idForNew(path: string, body: unknown): string {
  return unanswered.get(keyOf(path, body)) ?? newId();
}

/**
 * Makes something new. When the answer is lost, nobody knows whether it was saved; trying again with the same id
 * gets the first answer instead of a second copy. Other changes set a value, so repeating them does no harm.
 */
export async function create<T>(path: string, body: unknown, mutationId = idForNew(path, body)): Promise<T> {
  const key = keyOf(path, body);
  try {
    const answer = await api<T>(path, { method: 'POST', body, mutationId });
    unanswered.delete(key);
    return answer;
  } catch (err) {
    if (err instanceof NetworkError || (err instanceof ApiError && err.status >= 500)) unanswered.set(key, mutationId);
    else unanswered.delete(key);
    throw err;
  }
}

/** Plain-language message for any error an action can produce. */
export function describeError(err: unknown): string {
  if (err instanceof NetworkError) {
    return err.change ? "The server didn't answer, so this may or may not be saved. Try again." : "You're offline or the server can't be reached.";
  }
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
