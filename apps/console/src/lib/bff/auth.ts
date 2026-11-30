import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { ApiError, apiRequest } from '../../api/server-client';
import { accountProfileSchema } from '../account-schema';
import { apiErrorMessage } from '../api-errors';
import { loginApiResponseSchema } from '../api-schemas';
import { clearSession, createSession, readSession, writeSession } from '../session';
import { failure, noStore, readJson } from './response';

const credentialsSchema = z.object({
  email: z.email().transform((value) => value.trim().toLowerCase()),
  password: z.string().min(12).max(256),
});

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
  return apiErrorMessage(error, 'Graveshift could not complete the request. Try again.', {
    401: signedIn ? 'Your session expired. Sign in again.' : 'Email or password is not valid.',
  });
}

/** Returns null when the path belongs to the generic API proxy. */
export async function handleAuthRoute(
  request: NextRequest,
  path: string,
  method: string,
): Promise<NextResponse | null> {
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

  return null;
}
