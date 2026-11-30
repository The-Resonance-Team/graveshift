import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { accountProfileSchema } from '../../../../lib/account-schema';
import {
  emptyResponseSchema,
  githubConnectResponseSchema,
  githubIssueSettingsResponseSchema,
  githubRepositoryListSchema,
  loginApiResponseSchema,
  organizationListSchema,
  organizationSchema,
  projectSchema,
} from '../../../../lib/api-schemas';
import { isTrustedMutation } from '../../../../lib/csrf';
import { ApiError, apiRequest } from '../../../../api/server-client';
import { onboardingResponse } from '../../../../lib/data/onboarding-cache';
import {
  githubProjectCookieName,
  githubProjectCookieOptions,
} from '../../../../lib/github-callback';
import { clearSession, createSession, readSession, writeSession } from '../../../../lib/session';

const credentialsSchema = z.object({
  email: z.email().transform((value) => value.trim().toLowerCase()),
  password: z.string().min(12).max(256),
});

const jsonBodySchema = z.record(z.string(), z.unknown());

type ResolvedRoute = { path: string; schema: z.ZodType<unknown> };

function resolveRoute(method: string, path: string): ResolvedRoute | null {
  if (method === 'GET' && path === '/account/profile') {
    return { path, schema: accountProfileSchema };
  }
  if (method === 'POST' && path === '/account/change-password') {
    return { path, schema: emptyResponseSchema };
  }
  if (method === 'POST' && path === '/onboarding/org') {
    return { path, schema: accountProfileSchema };
  }
  if (method === 'GET' && path === '/organizations') {
    return { path, schema: organizationListSchema };
  }
  if (method === 'POST' && path === '/organizations') {
    return { path, schema: organizationSchema };
  }
  if (/^\/organizations\/[^/]+\/projects$/.test(path)) {
    if (method === 'GET') return { path, schema: z.array(projectSchema) };
    if (method === 'POST') return { path, schema: projectSchema };
  }
  if (method === 'POST' && path === '/github/connect') {
    return { path, schema: githubConnectResponseSchema };
  }
  if (method === 'GET' && path === '/github/repositories') {
    return { path, schema: githubRepositoryListSchema };
  }
  if (method === 'POST' && path === '/github/issue-settings') {
    return { path, schema: githubIssueSettingsResponseSchema };
  }
  return null;
}

function noStore(response: NextResponse) {
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return response;
}

function failure(status: number, message: string) {
  return noStore(NextResponse.json({ message }, { status }));
}

function trustedRequest(request: NextRequest) {
  return isTrustedMutation({
    method: request.method,
    origin: request.headers.get('origin'),
    fetchSite: request.headers.get('sec-fetch-site'),
    requestOrigin: request.nextUrl.origin,
    configuredOrigin: process.env.GRAVESHIFT_CONSOLE_URL?.replace(/\/$/, '') ?? undefined,
  });
}

async function readJson<T>(request: NextRequest, schema: z.ZodType<T>) {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > 32_768) throw new z.ZodError([]);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > 32_768) throw new z.ZodError([]);
  return schema.parse(JSON.parse(text));
}

async function establishSession(email: string, password: string) {
  const login = await apiRequest('/api/auth/login', loginApiResponseSchema, {
    method: 'POST',
    body: { email, password },
  });
  const profile = await apiRequest('/api/account/profile', accountProfileSchema, {
    token: login.data.access_token,
  });
  return createSession(login.data.access_token, profile.data);
}

async function sessionResponse(session: Awaited<ReturnType<typeof createSession>>) {
  const response = noStore(NextResponse.json({ account: session.payload.account }));
  await writeSession(response, session.payload);
  return response;
}

function requestMessage(error: ApiError, signedIn: boolean) {
  if (error.status === 401) {
    return signedIn ? 'Your session expired. Sign in again.' : 'Email or password is not valid.';
  }
  if (error.status === 403) return 'You do not have access to this Organization or Project.';
  if (error.status === 404) return 'The requested resource was not found.';
  if (error.status === 409) return 'That name or slug is already used. Choose another value.';
  if (error.status === 422) return 'Check the submitted values and try again.';
  if (error.status === 429) return 'Too many requests. Try again shortly.';
  return 'Graveshift could not complete the request. Try again.';
}

async function handle(request: NextRequest) {
  if (!trustedRequest(request)) return failure(403, 'The request origin is not allowed');
  const path = request.nextUrl.pathname.slice('/api/console'.length) || '/';
  const method = request.method.toUpperCase();

  try {
    if (method === 'POST' && path === '/auth/login') {
      const input = await readJson(request, credentialsSchema);
      try {
        return await sessionResponse(await establishSession(input.email, input.password));
      } catch (error) {
        if (error instanceof ApiError) return failure(error.status, requestMessage(error, false));
        throw error;
      }
    }

    if (method === 'POST' && path === '/auth/register') {
      const input = await readJson(request, credentialsSchema);
      try {
        await apiRequest('/api/register', accountProfileSchema, {
          method: 'POST',
          body: input,
        });
        return await sessionResponse(await establishSession(input.email, input.password));
      } catch (error) {
        if (error instanceof ApiError) {
          const message =
            error.status === 409
              ? 'An account with this email already exists.'
              : requestMessage(error, false);
          return failure(error.status, message);
        }
        throw error;
      }
    }

    if (method === 'POST' && path === '/auth/logout') {
      const response = noStore(NextResponse.json({ signedOut: true }));
      clearSession(response);
      response.headers.set('Clear-Site-Data', '"cookies", "storage", "cache"');
      return response;
    }

    if (method === 'GET' && path === '/session') {
      const session = await readSession();
      if (session === null) {
        const response = failure(401, 'Sign in to continue.');
        clearSession(response);
        return response;
      }
      try {
        const profile = await apiRequest('/api/account/profile', accountProfileSchema, {
          token: session.accessToken,
        });
        const refreshed = { ...session, account: profile.data };
        const response = noStore(NextResponse.json({ account: profile.data }));
        await writeSession(response, refreshed);
        return response;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          const response = failure(401, 'Your session expired. Sign in again.');
          clearSession(response);
          return response;
        }
        throw error;
      }
    }

    const route = resolveRoute(method, path);
    if (route === null) return failure(404, 'The console API route was not found.');
    const session = await readSession();
    if (session === null) {
      const response = failure(401, 'Sign in to continue.');
      clearSession(response);
      return response;
    }
    const body =
      method === 'GET' || method === 'HEAD' ? undefined : await readJson(request, jsonBodySchema);
    try {
      const result = await apiRequest(`/api${route.path}`, route.schema, {
        method: method as 'GET' | 'POST' | 'PATCH' | 'DELETE',
        token: session.accessToken,
        body,
        query: request.nextUrl.searchParams,
      });
      const responseBody =
        route.path === '/onboarding/org'
          ? onboardingResponse(accountProfileSchema.parse(result.data))
          : result.data;
      const response = noStore(NextResponse.json(responseBody, { status: result.status }));
      if (route.path === '/github/connect') {
        const projectId = z
          .string()
          .regex(/^[0-9]{1,20}$/)
          .parse(body?.projectId);
        const isProduction = process.env.NODE_ENV === 'production';
        response.cookies.set(
          githubProjectCookieName(isProduction),
          projectId,
          githubProjectCookieOptions(isProduction),
        );
      }
      return response;
    } catch (error) {
      if (error instanceof ApiError) {
        const response = failure(error.status, requestMessage(error, true));
        if (error.status === 401) clearSession(response);
        return response;
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return failure(400, 'The request body is not valid.');
    }
    return failure(502, 'The Graveshift API returned an unexpected response.');
  }
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
