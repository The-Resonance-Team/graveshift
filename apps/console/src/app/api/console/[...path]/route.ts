import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { accountProfileSchema } from '../../../../lib/account-schema';
import {
  emptyResponseSchema,
  githubConnectResponseSchema,
  githubIssueSettingsResponseSchema,
  githubRepositoryListSchema,
  organizationListSchema,
  organizationSchema,
  projectSchema,
} from '../../../../lib/api-schemas';
import { ApiError, apiRequest } from '../../../../api/server-client';
import { apiErrorMessage } from '../../../../lib/api-errors';
import { handleAuthRoute } from '../../../../lib/bff/auth';
import { failure, noStore, readJson, trustedRequest } from '../../../../lib/bff/response';
import { onboardingResponse } from '../../../../lib/data/onboarding-cache';
import {
  githubProjectCookieName,
  githubProjectCookieOptions,
} from '../../../../lib/github-callback';
import { clearSession, readSession } from '../../../../lib/session';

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

function requestMessage(error: ApiError) {
  return apiErrorMessage(error, 'Graveshift could not complete the request. Try again.', {
    401: 'Your session expired. Sign in again.',
  });
}

async function handle(request: NextRequest) {
  if (!trustedRequest(request)) return failure(403, 'The request origin is not allowed');
  const path = request.nextUrl.pathname.slice('/api/console'.length) || '/';
  const method = request.method.toUpperCase();

  try {
    const authResponse = await handleAuthRoute(request, path, method);
    if (authResponse !== null) return authResponse;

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
        const response = failure(error.status, requestMessage(error));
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
