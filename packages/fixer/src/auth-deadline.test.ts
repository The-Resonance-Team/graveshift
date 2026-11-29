import { generateKeyPairSync } from 'node:crypto';

import { expect, test } from 'bun:test';

import { createAppAuth } from './auth';
import { controlledRequests } from './request-tracker.test-helper';
import { createRestClient } from './rest';
import { repo } from './test-helpers';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const now = 1_900_000_000_000;
const options = {
  appId: '1',
  privateKeyPem: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
  installations: { [repo.repo]: 9 },
  now: () => now,
};

const tokenResponse = (token: string) =>
  Response.json({ token, expires_at: new Date(now + 120_000).toISOString() });

function deferredTransport() {
  const requests: Array<{
    input: Parameters<typeof fetch>[0];
    init?: RequestInit;
    response: PromiseWithResolvers<Response>;
    signal: AbortSignal;
  }> = [];
  const { notify, waitForRequests } = controlledRequests(requests);
  const fetchFn: typeof fetch = Object.assign(
    (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      if (!(init?.signal instanceof AbortSignal))
        throw new Error('refresh needs a deadline signal');
      const response = Promise.withResolvers<Response>();
      requests.push({ response, signal: init.signal, input: _input, init });
      notify();
      return response.promise;
    },
    { preconnect: fetch.preconnect },
  );
  const requestAt = (index: number) => {
    const request = requests[index];
    if (!request) throw new Error(`missing request ${index}`);
    return request;
  };
  return { fetchFn, requests, requestAt, waitForRequests };
}

test('one deadline bounds a stalled token request and a shared refresh can retry', async () => {
  const { fetchFn, requests, requestAt, waitForRequests } = deferredTransport();
  const auth = createAppAuth({ ...options, fetch: fetchFn, timeoutMs: 20 });
  const failed = Promise.allSettled([
    auth.installationToken(repo.repo),
    auth.installationToken(repo.repo),
  ]);
  await waitForRequests(1);
  const first = requestAt(0);
  first.signal.addEventListener('abort', () => first.response.reject(first.signal.reason), {
    once: true,
  });
  const failures = await failed;
  expect(requests).toHaveLength(1);
  expect(first.signal.aborted).toBe(true);
  expect(failures.map((failure) => failure.status)).toEqual(['rejected', 'rejected']);
  for (const failure of failures) {
    if (failure.status !== 'rejected') throw new Error('expected a refresh timeout');
    expect(failure.reason).toMatchObject({
      code: 'GITHUB_AUTH_FAILED',
      message: 'installation token request timed out',
    });
  }
  const recovered = Promise.all([
    auth.installationToken(repo.repo),
    auth.installationToken(repo.repo),
  ]);
  await waitForRequests(2);
  expect(requests).toHaveLength(2);
  requestAt(1).response.resolve(tokenResponse('recovered'));
  expect(await recovered).toEqual(['recovered', 'recovered']);
  expect(await auth.installationToken(repo.repo)).toBe('recovered');
  expect(requests).toHaveLength(2);
});

test.each([
  { name: 'invalid JSON', text: 'private-invalid-json-token' },
  {
    name: 'invalid expiry',
    text: JSON.stringify({ token: 'private-invalid-expiry-token', expires_at: 'not-a-date' }),
  },
])('$name response text does not reach the error', async ({ text }) => {
  const { fetchFn, requestAt, waitForRequests } = deferredTransport();
  const auth = createAppAuth({ ...options, fetch: fetchFn });
  const result = auth.installationToken(repo.repo);
  await waitForRequests(1);
  requestAt(0).response.resolve(new Response(text));
  await expect(result).rejects.toMatchObject({ code: 'GITHUB_AUTH_FAILED' });
  try {
    await result;
  } catch (error) {
    expect(String(error)).not.toContain('private-');
    expect(String(error).length).toBeLessThan(200);
  }
});

test('one REST deadline covers credential acquisition and the repository request', async () => {
  const { fetchFn, requests } = deferredTransport();
  const auth = createAppAuth({ ...options, fetch: fetchFn, timeoutMs: 10_000 });
  let repositoryCalls = 0;
  const repositoryFetch: typeof fetch = Object.assign(
    async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      repositoryCalls++;
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return Response.json({ tree: { sha: 'base-tree' } });
    },
    { preconnect: fetch.preconnect },
  );
  const result = createRestClient(auth, repositoryFetch, 20).getCommitTree(repo.repo, 'base-sha');
  await expect(result).rejects.toMatchObject({
    code: 'GITHUB_API_ERROR',
    message: 'GET GitHub request timed out',
  });
  expect(requests[0]?.signal.aborted).toBe(false);
  expect(requests).toHaveLength(1);
  expect(repositoryCalls).toBe(0);
});

test('the shared REST deadline bounds a repository transport that ignores cancellation', async () => {
  let repositoryCalls = 0;
  const repositoryFetch: typeof fetch = Object.assign(
    async () => {
      repositoryCalls++;
      return new Promise<Response>(() => {});
    },
    { preconnect: fetch.preconnect },
  );
  const client = createRestClient({ installationToken: async () => 'token' }, repositoryFetch, 20);
  await expect(client.getCommitTree(repo.repo, 'base-sha')).rejects.toMatchObject({
    code: 'GITHUB_API_ERROR',
    message: 'GET GitHub request timed out',
  });
  expect(repositoryCalls).toBe(1);
});

test('a token that arrives after the REST deadline cannot start a repository write', async () => {
  const token = Promise.withResolvers<string>();
  let repositoryCalls = 0;
  const repositoryFetch: typeof fetch = Object.assign(
    async () => {
      repositoryCalls++;
      return Response.json({ sha: 'commit' });
    },
    { preconnect: fetch.preconnect },
  );
  const client = createRestClient({ installationToken: () => token.promise }, repositoryFetch, 20);
  await expect(client.createBlob(repo.repo, 'content')).rejects.toMatchObject({
    code: 'GITHUB_API_ERROR',
    message: 'POST GitHub request timed out',
  });
  token.resolve('late-token');
  await Promise.resolve();
  await Promise.resolve();
  expect(repositoryCalls).toBe(0);
});

test.each([0, -1, 30_001, Infinity])('rejects an invalid refresh timeout of %s', (timeoutMs) => {
  expect(() => createAppAuth({ ...options, timeoutMs })).toThrow(
    'invalid installation token timeout',
  );
});

test('a short credential deadline still bounds a REST call before the request deadline', async () => {
  const { fetchFn, requests } = deferredTransport();
  const auth = createAppAuth({ ...options, fetch: fetchFn, timeoutMs: 20 });
  let repositoryCalls = 0;
  const repositoryFetch: typeof fetch = Object.assign(
    async () => {
      repositoryCalls++;
      return Response.json({ object: { sha: 'base' } });
    },
    { preconnect: fetch.preconnect },
  );
  const client = createRestClient(auth, repositoryFetch);
  await expect(client.getCommitTree(repo.repo, 'base-sha')).rejects.toMatchObject({
    code: 'GITHUB_AUTH_FAILED',
    message: 'installation token request timed out',
  });
  expect(requests).toHaveLength(1);
  expect(repositoryCalls).toBe(0);
});
