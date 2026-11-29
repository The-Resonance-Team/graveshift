import { GraveshiftError } from '@graveshift/core';
import { Octokit } from '@octokit/rest';
import { z } from 'zod';

import type { GitHubAppAuth } from './auth';

export class GitHubApiError extends GraveshiftError<'GITHUB_API_ERROR'> {
  constructor(message: string) {
    super('GITHUB_API_ERROR', message);
  }
}

type OctokitClient = InstanceType<typeof Octokit>;
type RepoParts = { owner: string; repository: string };
type RequestOptions = { signal: AbortSignal; redirect: 'error' };
type Operation = (
  client: OctokitClient,
  parts: RepoParts,
  request: RequestOptions,
) => Promise<{ data: unknown }>;
type GitHubRequest = <T>(
  repo: string,
  method: string,
  schema: z.ZodType<T>,
  operation: Operation,
) => Promise<T>;

function repoParts(repo: string): RepoParts {
  const parts = repo.split('/');
  const owner = parts[0];
  const name = parts[1];
  if (
    parts.length !== 2 ||
    owner === undefined ||
    owner === '' ||
    owner === '.' ||
    owner === '..' ||
    name === undefined ||
    name === '' ||
    name === '.' ||
    name === '..'
  ) {
    throw new GitHubApiError('invalid repository');
  }
  return { owner, repository: name };
}

export function repositoryArgs(parts: RepoParts) {
  return {
    owner: parts.owner,
    repo: parts.repository,
    headers: {
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'x-github-api-version': '2022-11-28',
    },
  };
}

export function responseStatus(error: unknown): number | undefined {
  if (!(error instanceof Error) || !('response' in error)) return undefined;
  const response = error.response;
  if (typeof response !== 'object' || response === null || !('status' in response))
    return undefined;
  return typeof response.status === 'number' ? response.status : undefined;
}

export function createGitHubRequest(
  auth: GitHubAppAuth,
  fetchFn: typeof fetch,
  timeoutMs = 30_000,
): GitHubRequest {
  return async function call<T>(
    repo: string,
    method: string,
    schema: z.ZodType<T>,
    operation: Operation,
  ): Promise<T> {
    const parts = repoParts(repo);
    const request: RequestOptions = {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    };
    if (request.signal.aborted) throw new GitHubApiError(method + ' GitHub request timed out');
    const expired = Promise.withResolvers<never>();
    const abort = () => expired.reject(new GitHubApiError(method + ' GitHub request timed out'));
    request.signal.addEventListener('abort', abort, { once: true });
    let data: unknown;
    try {
      const operationPromise = (async () => {
        const token = await auth.installationToken(repo);
        request.signal.throwIfAborted();
        const client = new Octokit({
          auth: token,
          request: { fetch: fetchFn },
        });
        return operation(client, parts, request);
      })();
      ({ data } = await Promise.race([operationPromise, expired.promise]));
    } catch (error) {
      if (request.signal.aborted) {
        throw new GitHubApiError(method + ' GitHub request timed out');
      }
      const status = responseStatus(error);
      if (status !== undefined) {
        throw new GitHubApiError(method + ' GitHub request responded ' + status);
      }
      if (error instanceof Error && 'code' in error && error.code === 'GITHUB_AUTH_FAILED') {
        throw error;
      }
      throw new GitHubApiError(method + ' GitHub request could not be completed');
    } finally {
      request.signal.removeEventListener('abort', abort);
    }
    return schema.parse(data);
  };
}
