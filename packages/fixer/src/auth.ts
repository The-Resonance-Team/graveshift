import { GraveshiftError } from '@graveshift/core';
import { createAppAuth as createOctokitAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/rest';
import { z } from 'zod';

import { responseStatus } from './github-request';

export class GitHubAuthError extends GraveshiftError<'GITHUB_AUTH_FAILED'> {
  constructor(message: string) {
    super('GITHUB_AUTH_FAILED', message);
  }
}

// R1.1: the app is installed on selected repositories only, so a repo without an installation id has no token
export interface GitHubAppAuth {
  installationToken(repo: string): Promise<string>;
}

const TokenResponse = z.object({ token: z.string().min(1), expires_at: z.string() });

export interface AppAuthOptions {
  appId: string;
  privateKeyPem: string;
  installations: Record<string, number>;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

export function createAppAuth({
  appId,
  privateKeyPem,
  installations,
  fetch: fetchFn = fetch,
  now = Date.now,
  timeoutMs = 30_000,
}: AppAuthOptions): GitHubAppAuth {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw new GitHubAuthError('invalid installation token timeout');
  }
  const appAuth = createOctokitAppAuth({ appId, privateKey: privateKeyPem });
  const cache = new Map<string, { token: string; expiresAt: number }>();
  const pending = new Map<string, Promise<string>>();

  async function requestToken(installation: number, repository: string, signal: AbortSignal) {
    let data: unknown;
    try {
      const app = await appAuth({ type: 'app' });
      const client = new Octokit({
        request: { fetch: fetchFn, redirect: 'error', signal },
      });
      ({ data } = await client.rest.apps.createInstallationAccessToken({
        installation_id: installation,
        repositories: [repository],
        headers: {
          accept: 'application/vnd.github+json',
          authorization: 'Bearer ' + app.token,
          'content-type': 'application/json',
        },
      }));
    } catch (error) {
      if (error instanceof GitHubAuthError) throw error;
      signal.throwIfAborted();
      const status = responseStatus(error);
      if (status !== undefined) {
        throw new GitHubAuthError('installation token request failed with ' + status);
      }
      throw new GitHubAuthError('installation token response could not be read');
    }
    let parsed: z.infer<typeof TokenResponse>;
    try {
      parsed = TokenResponse.parse(data);
    } catch {
      throw new GitHubAuthError('installation token response could not be read');
    }
    const expiresAt = Date.parse(parsed.expires_at);
    if (!Number.isFinite(expiresAt) || expiresAt <= now()) {
      throw new GitHubAuthError('installation token response has an invalid expiry');
    }
    return { token: parsed.token, expiresAt };
  }

  return {
    async installationToken(repo) {
      const installation = installations[repo];
      if (installation === undefined) throw new GitHubAuthError(`app is not installed on ${repo}`);
      const parts = repo.split('/');
      const repository = parts[1];
      if (
        parts.length !== 2 ||
        !parts[0] ||
        !repository ||
        ['.', '..'].includes(parts[0]) ||
        ['.', '..'].includes(repository)
      )
        throw new GitHubAuthError('invalid repository');
      const cached = cache.get(repo);
      if (cached && cached.expiresAt - now() > 60_000) return cached.token;
      const active = pending.get(repo);
      if (active) return active;
      const refresh = (async () => {
        const signal = AbortSignal.timeout(timeoutMs);
        const expired = Promise.withResolvers<never>();
        const abort = () =>
          expired.reject(new GitHubAuthError('installation token request timed out'));
        signal.addEventListener('abort', abort, { once: true });
        try {
          // Race the complete read as an injected transport may ignore cancellation.
          const token = await Promise.race([
            requestToken(installation, repository, signal),
            expired.promise,
          ]);
          signal.throwIfAborted();
          cache.set(repo, token);
          return token.token;
        } catch (error) {
          if (error instanceof GitHubAuthError) throw error;
          throw new GitHubAuthError(
            signal.aborted
              ? 'installation token request timed out'
              : 'installation token response could not be read',
          );
        } finally {
          signal.removeEventListener('abort', abort);
        }
      })();
      pending.set(repo, refresh);
      try {
        return await refresh;
      } finally {
        pending.delete(repo);
      }
    },
  };
}
