import 'server-only';

import { decodeJwt } from 'jose';
import type { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { cache } from 'react';

import type { AccountProfile } from './account-schema';
import {
  clearedSessionCookieOptions,
  decryptSession,
  encryptSession,
  sessionCookieName,
  sessionCookieOptions,
  type SessionPayload,
} from './session-crypto';

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function sessionSecret() {
  const secret = process.env.GRAVESHIFT_SESSION_SECRET;
  if (secret === undefined || secret.length < 32) {
    throw new Error('GRAVESHIFT_SESSION_SECRET must contain at least 32 characters');
  }
  return secret;
}

export const readSession = cache(async (): Promise<SessionPayload | null> => {
  const store = await cookies();
  const token = store.get(sessionCookieName(isProduction()))?.value;
  if (token === undefined) return null;
  return decryptSession(token, sessionSecret());
});

export const getSessionAccount = cache(async (): Promise<AccountProfile | null> => {
  return (await readSession())?.account ?? null;
});

export async function createSession(accessToken: string, account: AccountProfile) {
  const claims = decodeJwt(accessToken);
  if (claims.exp === undefined || claims.exp <= Math.floor(Date.now() / 1000)) {
    throw new Error('The Account API returned an invalid session token');
  }
  const payload: SessionPayload = { accessToken, account, expiresAt: claims.exp };
  return { payload, token: await encryptSession(payload, sessionSecret()) };
}

export async function writeSession(response: NextResponse, session: SessionPayload) {
  const token = await encryptSession(session, sessionSecret());
  response.cookies.set(
    sessionCookieName(isProduction()),
    token,
    sessionCookieOptions(session, isProduction()),
  );
}

export function clearSession(response: NextResponse) {
  response.cookies.set(
    sessionCookieName(isProduction()),
    '',
    clearedSessionCookieOptions(isProduction()),
  );
}
