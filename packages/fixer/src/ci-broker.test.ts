import { createHmac } from 'node:crypto';

import { expect, test } from 'bun:test';

import { createCiBroker } from './ci-broker';
import type { CiJob } from './ci-broker';

test('rejects an invalid webhook signature before accepting work', async () => {
  let accepted = 0;
  const broker = createCiBroker({
    secret: 'a-test-webhook-secret-with-32-bytes',
    repositories: [],
    enqueue: async () => {
      accepted++;
      return true;
    },
  });
  const response = await broker(
    new Request('http://broker.test/github', {
      method: 'POST',
      headers: {
        'x-hub-signature-256': `sha256=${'0'.repeat(64)}`,
        'x-github-event': 'pull_request',
        'x-github-delivery': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
      body: '{"action":"opened"}',
    }),
  );
  expect(response.status).toBe(401);
  expect(accepted).toBe(0);
});

test('admits an authenticated pull request only for its configured repository and exact head', async () => {
  const secret = 'a-test-webhook-secret-with-32-bytes';
  const payload = JSON.stringify({
    action: 'synchronize',
    number: 42,
    installation: { id: 12 },
    repository: { id: 34, full_name: 'owner/project' },
    pull_request: { number: 42, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
  });
  const jobs: CiJob[] = [];
  const broker = createCiBroker({
    secret,
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    enqueue: async (job) => {
      jobs.push(job);
      return true;
    },
  });
  const response = await broker(
    new Request('http://broker.test/github', {
      method: 'POST',
      headers: {
        'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`,
        'x-github-event': 'pull_request',
        'x-github-delivery': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
      body: payload,
    }),
  );
  expect(response.status).toBe(202);
  expect(jobs).toEqual([
    {
      deliveryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      installationId: 12,
      repositoryId: 34,
      repository: 'owner/project',
      pullNumber: 42,
      headSha: 'a'.repeat(40),
      jobKey: expect.stringMatching(/^[a-f0-9]{64}$/),
    },
  ]);
});

test('the idempotency key is unchanged if an authenticated body is replayed with a new delivery header', async () => {
  const secret = 'a-test-webhook-secret-with-32-bytes';
  const payload = JSON.stringify({
    action: 'opened',
    number: 42,
    installation: { id: 12 },
    repository: { id: 34, full_name: 'owner/project' },
    pull_request: { number: 42, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
  });
  const jobs: CiJob[] = [];
  const broker = createCiBroker({
    secret,
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    enqueue: async (job) => {
      jobs.push(job);
      return true;
    },
  });
  const responses = await Promise.all(
    ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'].map(
      (delivery) =>
        broker(
          new Request('http://broker.test/github', {
            method: 'POST',
            body: payload,
            headers: {
              'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`,
              'x-github-event': 'pull_request',
              'x-github-delivery': delivery,
            },
          }),
        ),
    ),
  );
  expect(responses.map((response) => response.status)).toEqual([202, 202]);
  expect(jobs).toHaveLength(2);
  expect(jobs[0]?.jobKey).toMatch(/^[a-f0-9]{64}$/);
  expect(jobs[0]?.jobKey).toBe(jobs[1]?.jobKey);
});

test('a stalled webhook body is rejected within the admission deadline', async () => {
  const broker = createCiBroker({
    secret: 'a-test-webhook-secret-with-32-bytes',
    repositories: [],
    bodyTimeoutMs: 25,
    enqueue: async () => true,
  });
  const body = new ReadableStream<Uint8Array>({ start() {} });
  const response = await broker(
    new Request('http://broker.test/github', {
      method: 'POST',
      body,
      headers: { 'x-hub-signature-256': `sha256=${'0'.repeat(64)}` },
    }),
  );
  expect(response.status).toBe(408);
});

test('a signed delivery for another repository is denied before queuing', async () => {
  const secret = 'a-test-webhook-secret-with-32-bytes';
  const payload = JSON.stringify({
    action: 'opened',
    number: 42,
    installation: { id: 12 },
    repository: { id: 35, full_name: 'owner/other' },
    pull_request: { number: 42, base: { repo: { id: 35 } }, head: { sha: 'a'.repeat(40) } },
  });
  let accepted = 0;
  const broker = createCiBroker({
    secret,
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    enqueue: async () => {
      accepted++;
      return true;
    },
  });
  const response = await broker(
    new Request('http://broker.test/github', {
      method: 'POST',
      body: payload,
      headers: {
        'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`,
        'x-github-event': 'pull_request',
        'x-github-delivery': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    }),
  );
  expect(response.status).toBe(403);
  expect(accepted).toBe(0);
});

test('an oversized streamed body is rejected before the queue is touched', async () => {
  let accepted = 0;
  const broker = createCiBroker({
    secret: 'a-test-webhook-secret-with-32-bytes',
    repositories: [],
    enqueue: async () => {
      accepted++;
      return true;
    },
  });
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(1024 * 1024 + 1));
      controller.close();
    },
  });
  const response = await broker(
    new Request('http://broker.test/github', {
      method: 'POST',
      body,
      headers: { 'x-hub-signature-256': `sha256=${'0'.repeat(64)}` },
    }),
  );
  expect(response.status).toBe(413);
  expect(accepted).toBe(0);
});

test('irrelevant signed pull request actions are acknowledged without work', async () => {
  const secret = 'a-test-webhook-secret-with-32-bytes';
  const payload = JSON.stringify({ action: 'closed' });
  let accepted = 0;
  const broker = createCiBroker({
    secret,
    repositories: [],
    enqueue: async () => {
      accepted++;
      return true;
    },
  });
  const response = await broker(
    new Request('http://broker.test/github', {
      method: 'POST',
      body: payload,
      headers: {
        'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`,
        'x-github-event': 'pull_request',
        'x-github-delivery': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    }),
  );
  expect(response.status).toBe(204);
  expect(accepted).toBe(0);
});

test('a stalled durable queue does not leave webhook admission hanging', async () => {
  const secret = 'a-test-webhook-secret-with-32-bytes';
  const payload = JSON.stringify({
    action: 'opened',
    number: 42,
    installation: { id: 12 },
    repository: { id: 34, full_name: 'owner/project' },
    pull_request: { number: 42, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
  });
  const broker = createCiBroker({
    secret,
    enqueueTimeoutMs: 25,
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    enqueue: () => new Promise<boolean>(() => {}),
  });
  const response = await broker(
    new Request('http://broker.test/github', {
      method: 'POST',
      body: payload,
      headers: {
        'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`,
        'x-github-event': 'pull_request',
        'x-github-delivery': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    }),
  );
  expect(response.status).toBe(503);
});

test('repository configuration cannot contain traversal segments', () => {
  expect(() =>
    createCiBroker({
      secret: 'a-test-webhook-secret-with-32-bytes',
      repositories: [{ installationId: 12, repositoryId: 34, repository: '../project' }],
      enqueue: async () => true,
    }),
  ).toThrow();
});
