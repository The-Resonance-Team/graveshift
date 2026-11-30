import { createHmac } from 'node:crypto';

import { expect, test } from 'bun:test';

import { createCiBroker } from './ci-broker';
import type { CiJob } from './ci-broker';
import { processCiJob } from './ci-worker';

async function admittedJob(): Promise<CiJob> {
  const secret = 'a-test-webhook-secret-with-32-bytes';
  const payload = JSON.stringify({
    action: 'opened',
    number: 42,
    installation: { id: 12 },
    repository: { id: 34, full_name: 'owner/project' },
    pull_request: { number: 42, base: { repo: { id: 34 } }, head: { sha: 'a'.repeat(40) } },
  });
  let job: CiJob | undefined;
  const broker = createCiBroker({
    secret,
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    enqueue: async (value) => {
      job = value;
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
  if (response.status !== 202 || !job) throw new Error('fixture admission failed');
  return job;
}

test('a stale pull request revision never starts a sandbox or publishes a check', async () => {
  const job = await admittedJob();
  let started = 0;
  let published = 0;
  const result = await processCiJob(job, {
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    currentHead: async () => ({ state: 'open', sha: 'b'.repeat(40) }),
    audit: async (event) => ({ jobKey: event.jobKey, phase: event.phase }),
    run: async () => {
      started++;
      return { conclusion: 'success', sandboxDeleted: true };
    },
    publish: async () => {
      published++;
    },
  });
  expect(result.status).toBe('stale');
  expect(started).toBe(0);
  expect(published).toBe(0);
});

test('an unacknowledged audit prevents sandbox execution', async () => {
  const job = await admittedJob();
  let started = 0;
  const result = await processCiJob(job, {
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    currentHead: async () => ({ state: 'open', sha: job.headSha }),
    audit: async () => {
      throw new Error('audit unavailable');
    },
    run: async () => {
      started++;
      return { conclusion: 'success', sandboxDeleted: true };
    },
    publish: async () => {},
  });
  expect(result.status).toBe('uncertain');
  expect(started).toBe(0);
});

test('unconfirmed sandbox deletion never publishes a successful check', async () => {
  const job = await admittedJob();
  let published = 0;
  const result = await processCiJob(job, {
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    currentHead: async () => ({ state: 'open', sha: job.headSha }),
    audit: async (event) => event,
    run: async () => ({ conclusion: 'success', sandboxDeleted: false }),
    publish: async () => {
      published++;
    },
  });
  expect(result.status).toBe('uncertain');
  expect(published).toBe(0);
});

test('a revision that changes during verification does not receive a check', async () => {
  const job = await admittedJob();
  let reads = 0;
  let published = 0;
  const result = await processCiJob(job, {
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    currentHead: async () => ({ state: 'open', sha: ++reads === 1 ? job.headSha : 'b'.repeat(40) }),
    audit: async (event) => event,
    run: async () => ({ conclusion: 'success', sandboxDeleted: true }),
    publish: async () => {
      published++;
    },
  });
  expect(result.status).toBe('stale');
  expect(published).toBe(0);
});

test('publishes only the audited result for the exact verified revision', async () => {
  const job = await admittedJob();
  const events: string[] = [];
  const result = await processCiJob(job, {
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    currentHead: async () => ({ state: 'open', sha: job.headSha }),
    audit: async (event) => {
      events.push(event.phase);
      return event;
    },
    run: async () => {
      events.push('run');
      return { conclusion: 'success', sandboxDeleted: true };
    },
    publish: async (check) => {
      events.push('publish');
      expect(check).toEqual({ job, name: 'graveshift/sandbox', conclusion: 'success' });
    },
  });
  expect(result.status).toBe('published');
  expect(events).toEqual(['sandbox_start', 'run', 'check_publish', 'publish']);
});

test('a modified queued job cannot reach GitHub or a sandbox', async () => {
  const job = await admittedJob();
  let calls = 0;
  const result = await processCiJob(
    { ...job, headSha: 'b'.repeat(40) },
    {
      repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
      currentHead: async () => {
        calls++;
        return { state: 'open', sha: 'b'.repeat(40) };
      },
      audit: async (event) => event,
      run: async () => {
        calls++;
        return { conclusion: 'success', sandboxDeleted: true };
      },
      publish: async () => {
        calls++;
      },
    },
  );
  expect(result.status).toBe('uncertain');
  expect(calls).toBe(0);
});

test('a timed out sandbox leaves the job uncertain and cannot publish a check', async () => {
  const job = await admittedJob();
  let published = 0;
  let signal: AbortSignal | undefined;
  const result = await processCiJob(job, {
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    timeoutMs: 25,
    currentHead: async () => ({ state: 'open', sha: job.headSha }),
    audit: async (event) => event,
    run: async (_job, attempt) => {
      signal = attempt;
      return new Promise(() => {});
    },
    publish: async () => {
      published++;
    },
  });
  expect(result.status).toBe('uncertain');
  expect(signal?.aborted).toBe(true);
  expect(published).toBe(0);
});

test('the sandbox runner cannot change the revision used for publication', async () => {
  const job = await admittedJob();
  let mutation = true;
  let published = '';
  const result = await processCiJob(job, {
    repositories: [{ installationId: 12, repositoryId: 34, repository: 'owner/project' }],
    currentHead: async () => ({ state: 'open', sha: job.headSha }),
    audit: async (event) => event,
    run: async (attempt) => {
      mutation = Reflect.set(attempt, 'headSha', 'b'.repeat(40));
      return { conclusion: 'success', sandboxDeleted: true };
    },
    publish: async (check) => {
      published = check.job.headSha;
    },
  });
  expect(mutation).toBe(false);
  expect(result.status).toBe('published');
  expect(published).toBe(job.headSha);
});
