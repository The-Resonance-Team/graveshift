import { expect, test } from 'bun:test';

import { createCiGitHub } from './ci-github';
import { ciJobKey } from './ci-job';
import type { CiJob } from './ci-job';
import { processCiJob } from './ci-worker';

test('the trusted App reads the exact PR and publishes a check for its verified head', async () => {
  const fields = {
    installationId: 12,
    repositoryId: 34,
    repository: 'owner/project',
    pullNumber: 42,
    headSha: 'a'.repeat(40),
  };
  const job: CiJob = {
    ...fields,
    jobKey: ciJobKey(fields),
    deliveryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  };
  const seen: Array<{ method: string; url: string; body: unknown }> = [];
  const fetchFn: typeof fetch = Object.assign(
    async (request: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = request instanceof Request ? request.url : String(request);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      seen.push({ method, url, body });
      if (url.includes('/pulls/42'))
        return Response.json({
          number: 42,
          state: 'open',
          head: { sha: job.headSha },
          base: { repo: { id: 34, full_name: 'owner/project' } },
        });
      if (method === 'GET' && url.includes('/check-runs')) {
        return Response.json({ total_count: 0, check_runs: [] });
      }
      if (method === 'POST' && url.endsWith('/check-runs'))
        return Response.json(
          {
            name: 'graveshift/sandbox',
            head_sha: job.headSha,
            external_id: job.jobKey,
            status: 'completed',
            conclusion: 'success',
            app: { id: 9 },
          },
          { status: 201 },
        );
      return new Response(null, { status: 404 });
    },
    { preconnect: fetch.preconnect },
  );
  const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
  const github = createCiGitHub({
    appId: 9,
    repositories,
    auth: { installationToken: async () => 'fixture-token' },
    fetch: fetchFn,
  });
  const result = await processCiJob(job, {
    repositories,
    currentHead: github.currentHead,
    publish: github.publish,
    audit: async (event) => event,
    run: async () => ({ conclusion: 'success', sandboxDeleted: true }),
  });
  expect(result.status).toBe('published');
  const write = seen.find((request) => request.method === 'POST');
  expect(write?.body).toMatchObject({
    name: 'graveshift/sandbox',
    head_sha: job.headSha,
    external_id: job.jobKey,
    status: 'completed',
    conclusion: 'success',
  });
  expect(seen.filter((request) => request.url.includes('/pulls/42'))).toHaveLength(2);
});

test.each([
  ['success', 'published'],
  ['failure', 'uncertain'],
] as const)(
  'existing App check with %s conclusion is handled safely',
  async (conclusion, expected) => {
    const fields = {
      installationId: 12,
      repositoryId: 34,
      repository: 'owner/project',
      pullNumber: 42,
      headSha: 'a'.repeat(40),
    };
    const job: CiJob = {
      ...fields,
      jobKey: ciJobKey(fields),
      deliveryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    };
    let writes = 0;
    const fetchFn: typeof fetch = Object.assign(
      async (request: Parameters<typeof fetch>[0], init?: RequestInit) => {
        const url = request instanceof Request ? request.url : String(request);
        if ((init?.method ?? 'GET') === 'POST') {
          writes++;
          return new Response(null, { status: 500 });
        }
        if (url.includes('/pulls/42'))
          return Response.json({
            number: 42,
            state: 'open',
            head: { sha: job.headSha },
            base: { repo: { id: 34, full_name: 'owner/project' } },
          });
        return Response.json({
          total_count: 1,
          check_runs: [
            {
              name: 'graveshift/sandbox',
              head_sha: job.headSha,
              external_id: job.jobKey,
              status: 'completed',
              conclusion,
              app: { id: 9 },
            },
          ],
        });
      },
      { preconnect: fetch.preconnect },
    );
    const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
    const github = createCiGitHub({
      appId: 9,
      repositories,
      auth: { installationToken: async () => 'fixture-token' },
      fetch: fetchFn,
    });
    const result = await processCiJob(job, {
      repositories,
      currentHead: github.currentHead,
      publish: github.publish,
      audit: async (event) => event,
      run: async () => ({ conclusion: 'success', sandboxDeleted: true }),
    });
    expect(result.status).toBe(expected);
    expect(writes).toBe(0);
  },
);

test('an incomplete check listing cannot authorize a new check', async () => {
  const fields = {
    installationId: 12,
    repositoryId: 34,
    repository: 'owner/project',
    pullNumber: 42,
    headSha: 'a'.repeat(40),
  };
  const job: CiJob = {
    ...fields,
    jobKey: ciJobKey(fields),
    deliveryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  };
  let writes = 0;
  const fetchFn: typeof fetch = Object.assign(
    async (request: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = request instanceof Request ? request.url : String(request);
      if ((init?.method ?? 'GET') === 'POST') {
        writes++;
        return new Response(null, { status: 500 });
      }
      if (url.includes('/pulls/42'))
        return Response.json({
          number: 42,
          state: 'open',
          head: { sha: job.headSha },
          base: { repo: { id: 34, full_name: 'owner/project' } },
        });
      return Response.json({ total_count: 101, check_runs: [] });
    },
    { preconnect: fetch.preconnect },
  );
  const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
  const github = createCiGitHub({
    appId: 9,
    repositories,
    auth: { installationToken: async () => 'fixture-token' },
    fetch: fetchFn,
  });
  const result = await processCiJob(job, {
    repositories,
    currentHead: github.currentHead,
    publish: github.publish,
    audit: async (event) => event,
    run: async () => ({ conclusion: 'success', sandboxDeleted: true }),
  });
  expect(result.status).toBe('uncertain');
  expect(writes).toBe(0);
});
