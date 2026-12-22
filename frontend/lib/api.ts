import { newId } from './ids';
import { activeTranslator } from './i18n/active';
import { translateKnown } from './i18n/core';
import type { ApiErrorBody, FieldProblem } from './types';

/** The server answered with an error. `code` is from the contract, e.g. TASK_STALE. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The exact case (docs/API.md), with what its sentence needs. */
  readonly reason: string;
  readonly values: Record<string, unknown>;
  /** What is wrong with each field of a refused request. */
  readonly problems: Record<string, FieldProblem> | undefined;
  readonly current: unknown;
  /** Names this request in the log of the server. */
  readonly requestId: string | null;

  constructor(status: number, body: ApiErrorBody | null, requestId: string | null = null) {
    const err = body?.error;
    super(err?.message ?? `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = err?.code ?? (status === 401 ? 'UNAUTHENTICATED' : status === 404 ? 'NOT_FOUND' : 'ERROR');
    this.reason = err?.reason ?? this.code;
    this.values = err?.values ?? {};
    this.problems = err?.problems;
    this.current = err?.current;
    this.requestId = requestId;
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
  /** Changes nothing, although it isn't a GET: a secret goes into the body, because addresses are logged. */
  readsOnly?: boolean;
};

/**
 * One place for every call to the API. Same origin, cookies included. Every state-changing request
 * sends a JSON content type, and a body of {} when there is none, as the server expects.
 */
export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const change = method !== 'GET' && !opts.readsOnly;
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
    throw new NetworkError(change);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text().catch(() => {
    throw new NetworkError(change);
  });
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // The web server or a proxy answered in the API's place, so the API itself can't be reached.
      if (res.ok || res.status >= 500) throw new NetworkError(change);
    }
  }
  if (!res.ok) throw new ApiError(res.status, data as ApiErrorBody | null, res.headers.get('X-Request-Id'));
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

const sayProblem = (problem: FieldProblem): string => {
  const { locale, t } = activeTranslator();
  return translateKnown(locale, `field.${problem.code}`, problem.values) ?? t('field.invalid');
};

/** The wrong fields of a refused request, each in the reader's words. Null when the server named none. */
export function fieldErrors(err: unknown): Record<string, string> | null {
  if (!(err instanceof ApiError) || !err.problems) return null;
  return Object.fromEntries(Object.entries(err.problems).map(([field, problem]) => [field, sayProblem(problem)]));
}

/**
 * Plain words for any error an action can produce, in the reader's language. The server's own English is never shown.
 * For the browser only: it uses the language of this tab.
 */
export function describeError(err: unknown): string {
  const { locale, t } = activeTranslator();
  if (err instanceof NetworkError) return err.change ? t('error.noAnswer') : t('error.offline');
  if (!(err instanceof ApiError)) return t('error.unknown');
  const first = err.code === 'VALIDATION' ? Object.values(err.problems ?? {})[0] : undefined;
  if (first) return sayProblem(first);
  const words = translateKnown(locale, `error.${err.reason}`, err.values) ?? translateKnown(locale, `error.${err.code}`, err.values) ?? t('error.unknown');
  // When the server is at fault, whoever runs it finds the cause with this number. Otherwise it would only be noise.
  return err.status >= 500 && err.requestId ? t('error.withId', { message: words, id: err.requestId }) : words;
}
