// Any address works here: it only stands in for this site, so the check gives the same result on the server and in the browser.
const HERE = 'http://tickln.invalid';

/** Where to go after signing in. Read the way the browser reads it, so that nothing that leads to another site gets through. */
export function safeNext(raw: string | null, fallback = '/start'): string {
  if (!raw?.startsWith('/') || !URL.canParse(raw, HERE)) return fallback;
  const url = new URL(raw, HERE);
  const path = url.pathname + url.search + url.hash;
  // "/.//evil.example" stays on this site but leaves "//evil.example" as its path.
  return url.origin === HERE && !path.startsWith('//') ? path : fallback;
}
