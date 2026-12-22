import { NextResponse, type NextRequest } from 'next/server';

const dev = process.env.NODE_ENV === 'development';

/**
 * Which code a page may run: only scripts that carry the number made for this one answer, and what those load.
 * Every page is rendered for its request anyway, since the language comes from it, so the number costs next to nothing.
 */
function policy(nonce: string, host: string | null) {
  // Older versions of Safari don't count a WebSocket to the same host as 'self'.
  const sockets = host && /^[\w.:[\]-]+$/.test(host) ? ` ws://${host} wss://${host}` : '';
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' ${dev ? `'unsafe-inline'` : `'nonce-${nonce}'`}`,
    // Colours of people and labels and the place of a dragged task are style attributes. They can't run anything.
    `style-src-attr 'unsafe-inline'`,
    `img-src 'self' data:`,
    `font-src 'self'`,
    `connect-src 'self'${sockets}`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = policy(nonce, request.headers.get('host'));
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp); // Next reads the number from here and puts it on its own scripts
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = { matcher: ['/((?!api/|socket.io/|_next/|fonts/|icon.svg).*)'] };
