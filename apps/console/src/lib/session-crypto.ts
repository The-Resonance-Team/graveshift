import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';

import { accountProfileSchema } from './account-schema';

const sessionSchema = z.object({
  accessToken: z.string().min(20),
  account: accountProfileSchema,
  expiresAt: z.number().int().positive(),
});

export type SessionPayload = z.infer<typeof sessionSchema>;

export const SESSION_COOKIE_NAMES = {
  production: '__Host-graveshift-session',
  development: 'graveshift-session',
} as const;

export function sessionCookieName(isProduction: boolean) {
  return isProduction ? SESSION_COOKIE_NAMES.production : SESSION_COOKIE_NAMES.development;
}

export function hasSessionCookie(
  cookies: { get(name: string): { value: string } | undefined },
  isProduction: boolean,
) {
  const name = sessionCookieName(isProduction);
  return (cookies.get(name)?.value.length ?? 0) > 0;
}

export function sessionCookieOptions(payload: SessionPayload, isProduction: boolean) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: Math.max(0, payload.expiresAt - Math.floor(Date.now() / 1000)),
    expires: new Date(payload.expiresAt * 1000),
  };
}

export function clearedSessionCookieOptions(isProduction: boolean) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
  };
}

async function sessionKey(secret: string) {
  if (secret.length < 32) {
    throw new Error('GRAVESHIFT_SESSION_SECRET must contain at least 32 characters');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return new Uint8Array(digest);
}

export async function encryptSession(payload: SessionPayload, secret: string) {
  const parsed = sessionSchema.parse(payload);
  const now = Math.floor(Date.now() / 1000);
  if (parsed.expiresAt <= now) {
    throw new Error('Cannot create an expired console session');
  }
  const key = await sessionKey(secret);
  return new EncryptJWT(parsed)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt(now)
    .setExpirationTime(parsed.expiresAt)
    .encrypt(key);
}

export async function decryptSession(
  token: string,
  secret: string,
): Promise<SessionPayload | null> {
  try {
    const key = await sessionKey(secret);
    const { payload } = await jwtDecrypt(token, key, {
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
      requiredClaims: ['exp', 'iat', 'accessToken', 'account', 'expiresAt'],
    });
    const parsed = sessionSchema.parse(payload);
    if (payload.exp !== parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}
