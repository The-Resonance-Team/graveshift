import { ConfigService } from '@nestjs/config';
import { HttpClient } from '@nestjs/http-client';
import { expect, test } from 'bun:test';

import { TEST_ROOT_ENV } from '../../test/fakes/auth-test-config';
import { rootEnvSchema } from '../config/env.schema';
import { GithubOauth } from './github-oauth';

const token = 'ghu_fixture_token';
const verifier = 'v'.repeat(43);
const env = rootEnvSchema.parse({
  ...TEST_ROOT_ENV,
  GRAVESHIFT_GITHUB_CLIENT_ID: 'client-id',
  GRAVESHIFT_GITHUB_CLIENT_SECRET: 'client-secret',
  GRAVESHIFT_GITHUB_CALLBACK_URL: 'https://test.example/api/github/callback',
});

function setup(responses: Response[]) {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      requests.push({
        url: String(input),
        ...(init === undefined ? {} : { init }),
      });
      const response = responses.shift();
      if (!response) throw new Error('unexpected fixture request');
      return response;
    },
    { preconnect: fetch.preconnect },
  );
  const oauth = new HttpClient({
    baseUrl: 'https://github.com',
    fetch: fetcher,
    redirect: 'error',
  });
  const api = new HttpClient({
    baseUrl: 'https://api.github.com',
    fetch: fetcher,
    redirect: 'error',
  });
  return {
    client: new GithubOauth(oauth, api, new ConfigService(env)),
    requests,
  };
}

const authorized = () => Response.json({ access_token: token, token_type: 'bearer' });
const expiringAuthorized = () =>
  Response.json({
    access_token: token,
    refresh_token: 'ghr_fixture_token',
    expires_in: 28_800,
    refresh_token_expires_in: 15_897_600,
    token_type: 'bearer',
  });
const revoked = () => new Response(null, { status: 204 });
const repository = (push: boolean) => ({
  id: 123,
  full_name: 'example/repo',
  private: false,
  permissions: { push },
});

test('checks the user token against the selected installation and repository', async () => {
  const { client, requests } = setup([
    authorized(),
    Response.json({ repositories: [repository(true)] }),
    revoked(),
  ]);
  expect(await client.verify('one-use-code', verifier, '456', 'Example/Repo')).toEqual({
    githubId: '123',
    installationId: '456',
    fullName: 'example/repo',
    private: false,
  });
  expect(requests[0]?.url).toBe('https://github.com/login/oauth/access_token');
  expect(JSON.parse(String(requests[0]?.init?.body))).toMatchObject({
    client_id: 'client-id',
    client_secret: 'client-secret',
    code: 'one-use-code',
    code_verifier: verifier,
    redirect_uri: 'https://test.example/api/github/callback',
  });
  expect(requests[1]?.url).toContain('/user/installations/456/repositories');
  expect(new Headers(requests[1]?.init?.headers).get('authorization')).toBe(`Bearer ${token}`);
  expect(requests[2]?.url).toBe('https://api.github.com/applications/client-id/token');
  expect(JSON.parse(String(requests[2]?.init?.body))).toEqual({
    access_token: token,
  });
  expect(new Headers(requests[2]?.init?.headers).get('authorization')).toBe(
    `Basic ${Buffer.from('client-id:client-secret').toString('base64')}`,
  );
});

test('revokes the grant when GitHub issues an expiring user token', async () => {
  const { client, requests } = setup([
    expiringAuthorized(),
    Response.json({ repositories: [repository(true)] }),
    revoked(),
  ]);
  await expect(client.verify('code', verifier, '456', 'example/repo')).resolves.toMatchObject({
    githubId: '123',
  });
  expect(requests[2]?.url).toBe('https://api.github.com/applications/client-id/grant');
  expect(JSON.parse(String(requests[2]?.init?.body))).toEqual({
    access_token: token,
  });
});

test('denies read-only and unavailable repositories', async () => {
  const readonly = setup([
    authorized(),
    Response.json({ repositories: [repository(false)] }),
    revoked(),
  ]);
  await expect(
    readonly.client.verify('code', verifier, '456', 'example/repo'),
  ).rejects.toMatchObject({
    status: 403,
  });
  const missing = setup([authorized(), Response.json({ repositories: [] }), revoked()]);
  await expect(
    missing.client.verify('code', verifier, '456', 'example/repo'),
  ).rejects.toMatchObject({
    status: 403,
  });
});

test('searches later installation pages without accepting another repository', async () => {
  const earlier = Array.from({ length: 100 }, (_, index) => ({
    id: index + 1,
    full_name: `example/other-${index}`,
  }));
  const { client, requests } = setup([
    authorized(),
    Response.json({ repositories: earlier }),
    Response.json({ repositories: [repository(true)] }),
    revoked(),
  ]);
  expect(await client.verify('code', verifier, '456', 'example/repo')).toMatchObject({
    githubId: '123',
  });
  expect(requests[2]?.url).toContain('page=2');
});

test('does not accept the link if the user token cannot be revoked', async () => {
  const { client } = setup([
    authorized(),
    Response.json({ repositories: [repository(true)] }),
    new Response('fixture-secret', { status: 500 }),
  ]);
  let failure: unknown;
  try {
    await client.verify('code', verifier, '456', 'example/repo');
  } catch (error) {
    failure = error;
  }
  expect(failure).toMatchObject({ status: 502 });
  expect(String(failure)).not.toContain('fixture-secret');
});

test('revokes a returned token even when its response type is malformed', async () => {
  const { client, requests } = setup([
    Response.json({ access_token: token, token_type: 'invalid' }),
    revoked(),
  ]);
  await expect(client.verify('code', verifier, '456', 'example/repo')).rejects.toMatchObject({
    status: 502,
  });
  expect(requests).toHaveLength(2);
  expect(requests[1]?.url).toBe('https://api.github.com/applications/client-id/token');
});

test('does not accept the link if an expiring token grant cannot be revoked', async () => {
  const { client, requests } = setup([
    expiringAuthorized(),
    Response.json({ repositories: [repository(true)] }),
    new Response('fixture-secret', { status: 500 }),
  ]);
  let failure: unknown;
  try {
    await client.verify('code', verifier, '456', 'example/repo');
  } catch (error) {
    failure = error;
  }
  expect(failure).toMatchObject({ status: 502 });
  expect(String(failure)).not.toContain('fixture-secret');
  expect(requests[2]?.url).toBe('https://api.github.com/applications/client-id/grant');
});

test('does not expose GitHub response bodies or credentials on failure', async () => {
  const { client } = setup([new Response('secret-response', { status: 500 })]);
  let failure: unknown;
  try {
    await client.verify('code', verifier, '456', 'example/repo');
  } catch (error) {
    failure = error;
  }
  expect(failure).toMatchObject({ status: 502 });
  expect(String(failure)).not.toContain('secret-response');
  expect(String(failure)).not.toContain('client-secret');
  expect(String(failure)).not.toContain(token);
});

test('rejects malformed inputs before any request', async () => {
  const { client, requests } = setup([]);
  await expect(client.verify('code', verifier, '1/2', 'example/repo')).rejects.toMatchObject({
    status: 403,
  });
  expect(requests).toHaveLength(0);
});
