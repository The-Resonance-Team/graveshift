import { expect, test } from 'bun:test';
import { PolicySchema } from '@graveshift/policy';
import type { PublicationIntent, WorkOutcome } from '@graveshift/work';

import { createDaemonApi } from './api/client';
import { contextClient } from './fix-context';
import {
  caller,
  claimedAttempt,
  context,
  diagnosis,
  envelope,
  item,
  policy,
  pr,
} from './flow-fixtures';
import { replayWork } from './recovery';

const facts = context();
const snapshot = { item: item(), version: 1, diagnosis };
const api = createDaemonApi({
  async get() {
    throw new Error('unexpected request');
  },
  async post(path, _body, schema) {
    if (path === '/internal/context') return schema.parse(facts.policy);
    if (path === '/internal/hauntings/context') {
      return schema.parse({
        incident: facts.incident,
        category: facts.category,
        deploymentId: facts.deploymentId,
        detections: [
          {
            id: 'signal-1',
            projectId: caller.projectId,
            eventId: envelope.id,
            traceId: envelope.traceId,
            rule: 'runtime.oom',
            service: 'checkout',
            severity: 'critical',
            fingerprint: envelope.fingerprint,
            message: 'Out of memory',
            observedAt: envelope.observedAt,
          },
        ],
      });
    }
    throw new Error('unexpected request');
  },
});

test('a fix cannot select a repository without a grant for its Project', async () => {
  const unlinked = PolicySchema.parse({
    ...policy,
    github: { repos: policy.github.repos.map(({ projectIds: _projectIds, ...repo }) => repo) },
  });
  await expect(contextClient(api, unlinked)(caller, snapshot)).rejects.toMatchObject({
    failure: 'invalid_context',
  });
});

test('a fix selects a repository granted to its Project', async () => {
  const granted = PolicySchema.parse({
    ...policy,
    github: {
      repos: policy.github.repos.map((repo) => ({ ...repo, projectIds: [caller.projectId] })),
    },
  });
  expect((await contextClient(api, granted)(caller, snapshot)).repo.repo).toBe('team/grave');
  const foreign = PolicySchema.parse({
    ...policy,
    github: { repos: policy.github.repos.map((repo) => ({ ...repo, projectIds: ['project-2'] })) },
  });
  await expect(contextClient(api, foreign)(caller, snapshot)).rejects.toMatchObject({
    failure: 'invalid_context',
  });
});

test('a different Project can map the same service without changing this Project target', async () => {
  const first = policy.github.repos[0];
  if (first === undefined) throw new Error('Missing fixture repository');
  const scoped = PolicySchema.parse({
    ...policy,
    github: {
      repos: [
        { ...first, projectIds: [caller.projectId] },
        { ...first, repo: 'other/checkout', projectIds: ['project-2'] },
      ],
    },
  });
  expect((await contextClient(api, scoped)(caller, snapshot)).repo.repo).toBe('team/grave');
});

test('a fix rejects two repositories mapped to the same service within one Project', async () => {
  const first = policy.github.repos[0];
  if (first === undefined) throw new Error('Missing fixture repository');
  const ambiguous = PolicySchema.parse({
    ...policy,
    github: {
      repos: [
        { ...first, projectIds: [caller.projectId] },
        { ...first, repo: 'team/other', projectIds: [caller.projectId] },
      ],
    },
  });
  await expect(contextClient(api, ambiguous)(caller, snapshot)).rejects.toMatchObject({
    failure: 'invalid_context',
  });
});

test('recovery does not access a repository after its Project grant is removed', async () => {
  const claim = claimedAttempt();
  const publication = {
    repo: pr.repo,
    branch: pr.branch,
    baseSha: 'base-1',
    treeHash: 'f'.repeat(64),
  };
  const pending = {
    ...claim.snapshot,
    activeAttempt: { ...claim.attempt, state: 'uncertain', publication, baseSha: 'base-1' },
  };
  const prior: WorkOutcome = {
    kind: 'fix',
    result: {
      item: item(),
      trigger: 'fix_now',
      effect: 'allow',
      ok: false,
      pr: null,
      reason: 'Publication needs reconciliation',
      failure: 'publication_uncertain',
      routing: null,
      attemptId: claim.attempt.id,
    },
  };
  let recovered = 0;
  let recoveredHash: string | undefined;
  const runtime = createDaemonApi({
    async get() {
      throw new Error('unexpected request');
    },
    async post(path, _body, schema) {
      if (path.endsWith('/replay')) return schema.parse(prior);
      if (path.endsWith('/read')) return schema.parse(pending);
      throw new Error('unexpected request');
    },
  }).work;
  const unavailable = async () => {
    throw new Error('unexpected request');
  };
  const unlinked = PolicySchema.parse({ ...policy, github: { repos: [] } });
  const options = {
    agents: [],
    runtime,
    policy: unlinked,
    context: unavailable,
    model: { generateText: unavailable },
    audit: async () => {},
    execute: unavailable,
    recover: async (intent: PublicationIntent) => {
      recovered++;
      recoveredHash = intent.treeHash;
      return undefined;
    },
  };
  const result = await replayWork(options, caller, 'work-1', { kind: 'fix_now', body: {} });
  expect(result).toEqual(prior);
  expect(recovered).toBe(0);
  await replayWork({ ...options, policy }, caller, 'work-1', { kind: 'fix_now', body: {} });
  expect(recovered).toBe(1);
  expect(recoveredHash).toBe(publication.treeHash);
  pending.activeAttempt.baseSha = 'different-base';
  await replayWork({ ...options, policy }, caller, 'work-1', { kind: 'fix_now', body: {} });
  expect(recovered).toBe(1);
});
