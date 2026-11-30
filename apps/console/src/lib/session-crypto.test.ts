import { describe, expect, test } from 'bun:test';

import {
  clearedSessionCookieOptions,
  decryptSession,
  encryptSession,
  sessionCookieName,
  sessionCookieOptions,
  type SessionPayload,
} from './session-crypto';

const secret = 'test-session-secret-that-is-long-enough-1234567890';
const account = {
  id: 'account-1',
  email: 'owner@example.test',
  mustChangePassword: false,
  organizations: [{ orgId: 'org-1', role: 'owner' as const }],
};

function payload(expiresAt = Math.floor(Date.now() / 1000) + 3600): SessionPayload {
  return { accessToken: 'a'.repeat(60), account, expiresAt };
}

describe('console session cookie', () => {
  test('encrypts and decrypts a session without exposing readable tokens', async () => {
    const token = await encryptSession(payload(), secret);
    expect(token).not.toContain('a'.repeat(60));
    expect(token.split('.')).toHaveLength(5);
    expect(await decryptSession(token, secret)).toEqual(payload());
  });

  test('rejects a tampered token, a wrong secret, and a short secret', async () => {
    const token = await encryptSession(payload(), secret);
    expect(await decryptSession(token.slice(0, -3) + 'abc', secret)).toBeNull();
    expect(await decryptSession(token, 'short-secret')).toBeNull();
    await expect(encryptSession(payload(), 'short-secret')).rejects.toThrow(/32 characters/);
  });

  test('refuses to create an expired session and expires cookie lifetime at the token', async () => {
    await expect(
      encryptSession(payload(Math.floor(Date.now() / 1000) - 1), secret),
    ).rejects.toThrow(/expired/);
    expect(sessionCookieOptions(payload(Math.floor(Date.now() / 1000) - 5), false).maxAge).toBe(0);
  });

  test('uses a host-only hardened cookie in production', () => {
    const options = sessionCookieOptions(payload(), true);
    expect(sessionCookieName(true)).toBe('__Host-graveshift-session');
    expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
    expect(clearedSessionCookieOptions(true).maxAge).toBe(0);
    expect(sessionCookieName(false)).toBe('graveshift-session');
  });
});
