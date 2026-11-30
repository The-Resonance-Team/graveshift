import { NextResponse, type NextRequest } from 'next/server';

import { isPublicPath } from './lib/auth-routes';
import { isTrustedMutation } from './lib/csrf';
import { configuredSessionSecret, decryptSession, sessionCookieName } from './lib/session-crypto';

function secureHeaders(response: NextResponse) {
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), geolocation=(), microphone=()');
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  return response;
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isProduction = process.env.NODE_ENV === 'production';
  if (pathname.startsWith('/api/console/')) {
    const configuredOrigin = process.env.GRAVESHIFT_CONSOLE_URL?.replace(/\/$/, '') ?? undefined;
    if (
      !isTrustedMutation({
        method: request.method,
        origin: request.headers.get('origin'),
        fetchSite: request.headers.get('sec-fetch-site'),
        requestOrigin: request.nextUrl.origin,
        configuredOrigin,
      })
    ) {
      return secureHeaders(
        NextResponse.json({ message: 'The request origin is not allowed' }, { status: 403 }),
      );
    }
  }

  if (!pathname.startsWith('/api/') && !isPublicPath(pathname)) {
    const token = request.cookies.get(sessionCookieName(isProduction))?.value;
    const secret = configuredSessionSecret();
    const session =
      token !== undefined && secret !== null ? await decryptSession(token, secret) : null;
    if (session === null) {
      const url = new URL('/sign-in', request.nextUrl.origin);
      url.searchParams.set('next', `${pathname}${request.nextUrl.search}`);
      return secureHeaders(NextResponse.redirect(url));
    }
  }

  return secureHeaders(NextResponse.next());
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
