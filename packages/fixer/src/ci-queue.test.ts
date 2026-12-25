import { createHmac } from 'node:crypto';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';

import { createCiBroker } from './ci-broker';
import { createCiQueue } from './ci-queue';
import { ciJobKey } from './ci-job';

test('a stale replay cannot reset a blocked revision without trusted reconciliation', async () => {
  const db = new Database(':memory:', { strict: true });
  try {
    const queue = createCiQueue(db, 4);
    const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
    const broker = createCiBroker({
      secret: 'a-test-webhook-secret-with-32-bytes',
      repositories,
      enqueue: queue.enqueue,
    });
    const payload = JSON.stringify({
      action: 'opened',
      number: 42,
      installation: { id: 12 },
      repository: { id: 34, full_name: 'owner/project' },
      pull_request: { number: 42, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
    });
    const admit = (delivery: string) =>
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
    const claim = queue.claim();
    if (!claim) throw new Error('job missing');
    queue.finish(claim, 'uncertain');
    queue.reconcile(claim, 'blocked');
    expect((await admit('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')).status).toBe(202);
    expect(queue.claim()).toBeNull();
  } finally {
    db.close();
  }
});

test('trusted reconciliation can release a stale revision for a later signed event', async () => {
  const db = new Database(':memory:', { strict: true });
  try {
    const queue = createCiQueue(db, 4);
    const base = {
      installationId: 12,
      repositoryId: 34,
      repository: 'owner/project',
      deliveryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      pullNumber: 42,
      headSha: 'a'.repeat(40),
    };
    const job = { ...base, jobKey: ciJobKey(base) };
    await queue.enqueue(job);
    const claim = queue.claim();
    if (!claim) throw new Error('job missing');
    queue.finish(claim, 'uncertain');
    queue.reconcile(claim, 'stale');
    expect(
      await queue.enqueue({ ...job, deliveryId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }),
    ).toBe(true);
    expect(queue.claim()?.job.pullNumber).toBe(42);
  } finally {
    db.close();
  }
});

test('terminal blocked revisions do not exhaust admission capacity', async () => {
  const db = new Database(':memory:', { strict: true });
  try {
    const queue = createCiQueue(db, 2);
    const base = {
      installationId: 12,
      repositoryId: 34,
      repository: 'owner/project',
      deliveryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      headSha: 'a'.repeat(40),
    };
    await queue.enqueue({ ...base, pullNumber: 1, jobKey: ciJobKey({ ...base, pullNumber: 1 }) });
    const first = queue.claim();
    if (!first) throw new Error('first job missing');
    queue.finish(first, 'uncertain');
    queue.reconcile(first, 'blocked');
    await queue.enqueue({ ...base, pullNumber: 2, jobKey: ciJobKey({ ...base, pullNumber: 2 }) });
    const second = queue.claim();
    if (!second) throw new Error('second job missing');
    queue.finish(second, 'uncertain');
    queue.reconcile(second, 'blocked');
    await expect(
      queue.enqueue({ ...base, pullNumber: 3, jobKey: ciJobKey({ ...base, pullNumber: 3 }) }),
    ).resolves.toBe(true);
    expect(queue.claim()?.job.pullNumber).toBe(3);
  } finally {
    db.close();
  }
});

test('the daemon attempt limit is configurable without allowing uncertain work', async () => {
  const db = new Database(':memory:', { strict: true });
  try {
    const queue = createCiQueue(db, 4, 2);
    const base = {
      installationId: 12,
      repositoryId: 34,
      repository: 'owner/project',
      deliveryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      headSha: 'a'.repeat(40),
    };
    const enqueue = (pullNumber: number) =>
      queue.enqueue({
        ...base,
        pullNumber,
        jobKey: ciJobKey({ ...base, pullNumber }),
      });
    await expect(
      queue.enqueue({ ...base, pullNumber: 1, jobKey: ciJobKey({ ...base, pullNumber: 1 }) }),
    ).resolves.toBe(true);
    await expect(enqueue(2)).resolves.toBe(true);
    const first = queue.claim();
    if (!first) throw new Error('first job missing');
    const second = queue.claim();
    if (!second) throw new Error('second job missing');
    expect(queue.claim()).toBeNull();
    queue.finish(second, 'published');
    await expect(enqueue(3)).resolves.toBe(true);
    expect(queue.claim()).not.toBeNull();
    queue.finish(first, 'uncertain');
    expect(queue.claim()).toBeNull();
  } finally {
    db.close();
  }
});

test('a worker crash retains its claim and prevents another attempt after restart', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-ci-'));
  const path = join(parent, 'queue.sqlite');
  const secret = 'a-test-webhook-secret-with-32-bytes';
  const repositories = [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }];
  const payload = JSON.stringify({
    action: 'opened',
    number: 42,
    installation: { id: 12 },
    repository: { id: 34, full_name: 'owner/project' },
    pull_request: { number: 42, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
  });
  let db = new Database(path, { create: true, strict: true });
  try {
    const queue = createCiQueue(db, 4);
    const broker = createCiBroker({ secret, repositories, enqueue: queue.enqueue });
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
    expect(response.status).toBe(202);
    const claim = queue.claim();
    if (!claim) throw new Error('job not claimed');
    db.close();
    db = new Database(path, { strict: true });
    const restarted = createCiQueue(db, 4);
    expect(restarted.claim()).toBeNull();
    expect(() => restarted.finish({ ...claim, owner: 'another-worker' }, 'stale')).toThrow();
    expect(restarted.claim()).toBeNull();
  } finally {
    db.close();
    await rm(parent, { recursive: true, force: true });
  }
});
