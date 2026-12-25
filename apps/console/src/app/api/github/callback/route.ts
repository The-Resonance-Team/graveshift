import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { apiRequest } from '../../../../api/server-client';
import {
  githubProjectCookieName,
  githubProjectCookieOptions,
} from '../../../../lib/github-callback';

const callbackSchema = z.object({
  code: z.string().min(1).max(4096),
  state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  iss: z.literal('https://github.com/login/oauth').optional(),
});

const connectedSchema = z.object({ connected: z.literal(true) });

function redirect(request: NextRequest, result: 'connected' | 'error', projectId?: string) {
  const url = new URL('/onboarding', request.nextUrl.origin);
  url.searchParams.set('github', result);
  if (projectId !== undefined) url.searchParams.set('projectId', projectId);
  const response = NextResponse.redirect(url);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.cookies.set(githubProjectCookieName(process.env.NODE_ENV === 'production'), '', {
    ...githubProjectCookieOptions(process.env.NODE_ENV === 'production'),
    maxAge: 0,
  });
  return response;
}

export async function GET(request: NextRequest) {
  const error = request.nextUrl.searchParams.get('error');
  if (error !== null) return redirect(request, 'error');
  const parsed = callbackSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return redirect(request, 'error');
  const projectId = request.cookies.get(
    githubProjectCookieName(process.env.NODE_ENV === 'production'),
  )?.value;
  try {
    await apiRequest('/api/github/callback', connectedSchema, {
      query: request.nextUrl.searchParams,
    });
  } catch {
    return redirect(request, 'error', projectId);
  }
  return redirect(request, 'connected', projectId);
}
