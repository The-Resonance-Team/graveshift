import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';

import { createCiBroker } from './ci-broker';
import { createCiQueue } from './ci-queue';
import { processCiJob } from './ci-worker';

test('replayed signed webhooks lead to one audited check for the exact revision', async () => {
  const db = new Database(':memory:', { strict: true });
  try {
    const queue = createCiQueue(db, 4);
    const secret = 'a-test-webhook-secret-with-32-bytes';
    const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
    const payload = JSON.stringify({
      action: 'opened',
      number: 42,
      installation: { id: 12 },
      repository: { id: 34, full_name: 'owner/project' },
      pull_request: { number: 42, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
    });
    const broker = createCiBroker({ secret, repositories, enqueue: queue.enqueue });
    const deliveries = [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ];
    const responses = await Promise.all(
      deliveries.map((delivery) =>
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
    const claim = queue.claim();
    if (!claim) throw new Error('job not claimed');
    expect(queue.claim()).toBeNull();
    let published = 0;
    const result = await processCiJob(claim.job, {
      repositories,
      currentHead: async () => ({ state: 'open', sha: claim.job.headSha }),
      audit: async (event) => event,
      run: async () => ({ conclusion: 'success', sandboxDeleted: true }),
      publish: async (check) => {
        published++;
        expect(check.job.headSha).toBe('a'.repeat(40));
      },
    });
    queue.finish(claim, result.status);
    expect(published).toBe(1);
    expect(queue.claim()).toBeNull();
  } finally {
    db.close();
  }
});

test('a signed revision can run again after a previous stale result', async () => {
  const db = new Database(':memory:', { strict: true });
  try {
    const queue = createCiQueue(db, 4);
    const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
    const payload = JSON.stringify({
      action: 'opened',
      number: 42,
      installation: { id: 12 },
      repository: { id: 34, full_name: 'owner/project' },
      pull_request: { number: 42, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
    });
    const broker = createCiBroker({
      secret: 'a-test-webhook-secret-with-32-bytes',
      repositories,
      enqueue: queue.enqueue,
    });
    const admit = async (delivery: string) =>
      broker(
        new Request('http://broker.test/github', {
          method: 'POST',
          body: payload,
          headers: {
            'x-hub-signature-256': `sha256=${createHmac('sha256', 'a-test-webhook-secret-with-32-bytes').update(payload).digest('hex')}`,
            'x-github-event': 'pull_request',
            'x-github-delivery': delivery,
          },
        }),
      );
    expect((await admit('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).status).toBe(202);
    const first = queue.claim();
    if (!first) throw new Error('first job missing');
    const result = await processCiJob(first.job, {
      repositories,
      currentHead: async () => ({ state: 'open', sha: 'b'.repeat(40) }),
      audit: async (event) => event,
      run: async () => ({ conclusion: 'success', sandboxDeleted: true }),
      publish: async () => {
        throw new Error('stale revision must not publish');
      },
    });
    queue.finish(first, result.status);
    expect(result.status).toBe('stale');
    expect((await admit('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')).status).toBe(202);
    const second = queue.claim();
    if (!second) throw new Error('stale terminal state suppressed a new signed revision');
    queue.finish(second, 'uncertain');
  } finally {
    db.close();
  }
});

test('an uncertain sandbox blocks later jobs even after the broker restarts', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-ci-'));
  const path = join(parent, 'queue.sqlite');
  const secret = 'a-test-webhook-secret-with-32-bytes';
  const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
  let db = new Database(path, { create: true, strict: true });
  try {
    const queue = createCiQueue(db, 4);
    const broker = createCiBroker({ secret, repositories, enqueue: queue.enqueue });
    const send = (number: number) => {
      const payload = JSON.stringify({
        action: 'opened',
        number,
        installation: { id: 12 },
        repository: { id: 34, full_name: 'owner/project' },
        pull_request: { number, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
      });
      return broker(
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
    };
    expect((await send(42)).status).toBe(202);
    const claim = queue.claim();
    if (!claim) throw new Error('job not claimed');
    const result = await processCiJob(claim.job, {
      repositories,
      currentHead: async () => ({ state: 'open', sha: claim.job.headSha }),
      audit: async (event) => event,
      run: async () => ({ conclusion: 'success', sandboxDeleted: false }),
      publish: async () => {
        throw new Error('must not publish');
      },
    });
    expect(result.status).toBe('uncertain');
    queue.finish(claim, result.status);
    expect((await send(43)).status).toBe(202);
    db.close();
    db = new Database(path, { strict: true });
    expect(createCiQueue(db, 4).claim()).toBeNull();
  } finally {
    db.close();
    await rm(parent, { recursive: true, force: true });
  }
});

test('trusted reconciliation releases a blocked attempt after confirmed deletion', async () => {
  const db = new Database(':memory:', { strict: true });
  try {
    const queue = createCiQueue(db, 4);
    const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
    const broker = createCiBroker({
      secret: 'a-test-webhook-secret-with-32-bytes',
      repositories,
      enqueue: queue.enqueue,
    });
    const admit = async (number: number) => {
      const payload = JSON.stringify({
        action: 'opened',
        number,
        installation: { id: 12 },
        repository: { id: 34, full_name: 'owner/project' },
        pull_request: { number, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
      });
      return broker(
        new Request('http://broker.test/github', {
          method: 'POST',
          body: payload,
          headers: {
            'x-hub-signature-256': `sha256=${createHmac('sha256', 'a-test-webhook-secret-with-32-bytes').update(payload).digest('hex')}`,
            'x-github-event': 'pull_request',
            'x-github-delivery': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          },
        }),
      );
    };
    expect((await admit(42)).status).toBe(202);
    const claim = queue.claim();
    if (!claim) throw new Error('job missing');
    queue.finish(claim, 'uncertain');
    expect((await admit(43)).status).toBe(202);
    expect(queue.claim()).toBeNull();
    expect(() => queue.reconcile({ ...claim, owner: 'forged-owner' }, 'blocked')).toThrow();
    expect(queue.claim()).toBeNull();
    queue.reconcile(claim, 'blocked');
    const next = queue.claim();
    if (!next || next.job.pullNumber !== 43)
      throw new Error('trusted reconciliation did not unblock');
    queue.finish(next, 'stale');
  } finally {
    db.close();
  }
});
