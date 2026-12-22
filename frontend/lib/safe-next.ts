// Any address works here: it only stands in for this site, so the check gives the same result on the server and in the browser.
const HERE = 'http://tickln.invalid';

/**
 * The way to `page` (/sign-in or /register) that comes back to `next` afterwards. The secret of an invitation goes behind #:
 * in the query every web server on the way could write it down.
 */
export function withNext(page: string, next: string): string {
  if (next === '/start') return page;
  const [path, secret] = next.split('#');
  return path === '/invite' && secret ? `${page}?next=${encodeURIComponent(path)}#${secret}` : `${page}?next=${encodeURIComponent(next)}`;
}

/** Where to go after signing in. Read the way the browser reads it, so that nothing that leads to another site gets through. */
export function safeNext(raw: string | null, fallback = '/start'): string {
  if (!raw?.startsWith('/') || !URL.canParse(raw, HERE)) return fallback;
  const url = new URL(raw, HERE);
  const path = url.pathname + url.search + url.hash;
  // "/.//evil.example" stays on this site but leaves "//evil.example" as its path.
  return url.origin === HERE && !path.startsWith('//') ? path : fallback;
}
