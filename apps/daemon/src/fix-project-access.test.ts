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
import { projectRepository, type ResolveRepository } from './repository-access';

const facts = context();
const snapshot = { item: item(), version: 1, diagnosis };
const linkedRepository = {
  id: 'repository-1',
  githubId: '12345',
  installationId: '98765',
  fullName: 'team/grave',
  private: true,
  accessible: true,
  autoIssues: false,
  publicConfirmed: false,
};

function testApi(linked: unknown = null) {
  return createDaemonApi({
    async get() {
      throw new Error('unexpected request');
    },
    async post(path, _body, schema) {
      if (path === '/internal/github/repository') return schema.parse(linked);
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
}

const api = testApi();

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

test('a stored Project link grants a configured repository and supplies its installation id', async () => {
  const global = PolicySchema.parse({
    ...policy,
    github: { repos: policy.github.repos.map(({ projectIds: _projectIds, ...repo }) => repo) },
  });
  const result = await contextClient(testApi(linkedRepository), global)(caller, snapshot);
  expect(result.repo.repo).toBe('team/grave');
  expect(result.installationId).toBe(98765);
});

test('lost access and conflicting grants fail closed', async () => {
  await expect(
    contextClient(testApi({ ...linkedRepository, accessible: false }), policy)(caller, snapshot),
  ).rejects.toMatchObject({ failure: 'invalid_context' });
  await expect(
    contextClient(testApi({ ...linkedRepository, fullName: 'other/repo' }), policy)(
      caller,
      snapshot,
    ),
  ).rejects.toMatchObject({ failure: 'invalid_context' });
});

test('a stored link cannot bypass missing or ambiguous repository policy', async () => {
  const missing = PolicySchema.parse({ ...policy, github: { repos: [] } });
  await expect(
    contextClient(testApi(linkedRepository), missing)(caller, snapshot),
  ).rejects.toMatchObject({
    failure: 'invalid_context',
  });
  const first = policy.github.repos[0];
  if (first === undefined) throw new Error('Missing fixture repository');
  const ambiguous = PolicySchema.parse({
    ...policy,
    github: { repos: [{ ...first }, { ...first, branchPrefix: 'other/' }] },
  });
  await expect(
    contextClient(testApi(linkedRepository), ambiguous)(caller, snapshot),
  ).rejects.toMatchObject({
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
  let recoveredInstallation: number | undefined;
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
  let selectedPolicy = unlinked;
  const repositories: ResolveRepository = async (projectId, service) => {
    const repo = projectRepository(selectedPolicy, projectId, service);
    return repo === undefined ? undefined : { policy: repo };
  };
  const options = {
    agents: [],
    runtime,
    policy: unlinked,
    context: unavailable,
    repositories,
    model: { generateText: unavailable },
    audit: async () => {},
    execute: unavailable,
    recover: async (intent: PublicationIntent, installationId?: number) => {
      recovered++;
      recoveredHash = intent.treeHash;
      recoveredInstallation = installationId;
      return undefined;
    },
  };
  const result = await replayWork(options, caller, 'work-1', { kind: 'fix_now', body: {} });
  expect(result).toEqual(prior);
  expect(recovered).toBe(0);
  selectedPolicy = policy;
  await replayWork({ ...options, policy }, caller, 'work-1', { kind: 'fix_now', body: {} });
  expect(recovered).toBe(1);
  expect(recoveredHash).toBe(publication.treeHash);
  expect(recoveredInstallation).toBeUndefined();
  pending.activeAttempt.baseSha = 'different-base';
  await replayWork({ ...options, policy }, caller, 'work-1', { kind: 'fix_now', body: {} });
  expect(recovered).toBe(1);
});
