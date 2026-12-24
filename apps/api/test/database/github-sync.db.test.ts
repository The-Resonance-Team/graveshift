import { ConfigService } from '@nestjs/config';
import { WorkItemSchema, type Diagnosis } from '@graveshift/core';
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';

import { rootEnvSchema } from '../../src/config/env.schema';
import { AuditRepo } from '../../src/audit/audit.repo';
import { GithubSyncRepo } from '../../src/github/github-sync.repo';
import type { GithubSyncClient } from '../../src/github/services/github-app.client';
import { GithubSyncService } from '../../src/github/services/github-sync.service';
import { PrismaIdentityRepo } from '../../src/identity/repo/identity.repo';
import type { PrismaService } from '../../src/infra/prisma.service';
import { TEST_ROOT_ENV } from '../fakes/auth-test-config';
import { dbTestEnabled, openTestDatabase, resetDatabase, workItemData } from './fixtures';

const diagnosis: Diagnosis = {
  id: 'diagnosis-1',
  incidentId: 'incident-1',
  rootCause: 'verified memory leak',
  evidence: [{ ref: 'log:1', excerpt: 'raw log evidence' }],
  confidence: 0.9,
  createdAt: '2026-11-30T00:00:00.000Z',
};

describe.skipIf(!dbTestEnabled)('durable GitHub issue and PR synchronization', () => {
  let db: PrismaService;
  let accountId: string;
  let repositoryId: string;
  let service: GithubSyncService;
  let client: {
    findIssueByMarker: ReturnType<typeof mock<GithubSyncClient['findIssueByMarker']>>;
    findCommentByMarker: ReturnType<typeof mock<GithubSyncClient['findCommentByMarker']>>;
    createIssue: ReturnType<typeof mock<GithubSyncClient['createIssue']>>;
    updateIssue: ReturnType<typeof mock<GithubSyncClient['updateIssue']>>;
    createComment: ReturnType<typeof mock<GithubSyncClient['createComment']>>;
  };

  beforeAll(async () => {
    db = await openTestDatabase();
  });

  beforeEach(async () => {
    await resetDatabase(db);
    const org = await db.orm.public.Organization.create({ name: 'Sync', slug: 'sync' });
    await db.orm.public.Project.create({
      projectId: '1001',
      orgId: org.id,
      name: 'Sync',
      slug: 'sync',
    });
    const account = await db.orm.public.Account.create({
      email: 'sync@example.test',
      passwordHash: 'fixture',
      mustChangePassword: false,
    });
    accountId = account.id;
    await db.orm.public.Membership.create({ accountId, orgId: org.id, role: 'member' });
    await db.orm.public.WorkItem.create({
      ...workItemData('1001', 'work-1'),
      service: 'api',
      diagnosis: diagnosis as never,
    });
    const repository = await db.orm.public.GithubRepository.create({
      projectId: '1001',
      githubId: '12345',
      installationId: '98765',
      fullName: 'team/api',
      private: false,
      accessible: true,
    });
    repositoryId = repository.id;
    await db.orm.public.GithubServiceLink.create({
      projectId: '1001',
      service: 'api',
      repositoryId,
    });
    client = {
      findIssueByMarker: mock<GithubSyncClient['findIssueByMarker']>(async () => undefined),
      findCommentByMarker: mock<GithubSyncClient['findCommentByMarker']>(async () => false),
      createIssue: mock<GithubSyncClient['createIssue']>(async () => ({
        number: 42,
        url: 'https://github.com/team/api/issues/42',
      })),
      updateIssue: mock<GithubSyncClient['updateIssue']>(async () => {}),
      createComment: mock<GithubSyncClient['createComment']>(async () => {}),
    };
    const env = rootEnvSchema.parse({
      ...TEST_ROOT_ENV,
      GRAVESHIFT_GITHUB_APP_ID: '123',
      GRAVESHIFT_GITHUB_PRIVATE_KEY: 'fixture-key',
    });
    service = new GithubSyncService(
      new GithubSyncRepo(db, new AuditRepo(db)),
      client,
      new PrismaIdentityRepo(db),
      new ConfigService(env),
    );
  });

  afterAll(async () => db?.onModuleDestroy());

  const item = () =>
    WorkItemSchema.parse({
      ...workItemData('1001', 'work-1'),
      service: 'api',
      startDate: null,
      dueDate: null,
      sprint: null,
      parent: null,
      draftPr: null,
    });

  test('automatic issues are opt-in and public repositories need explicit confirmation', async () => {
    const ensure = () =>
      db.transaction((tx) =>
        service.ensureInTx(tx, { projectId: '1001', item: item(), diagnosis }),
      );
    await ensure();
    expect(await db.orm.public.GithubIssueLink.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 0,
    });
    await expect(
      service.settings(accountId, {
        projectId: '1001',
        service: 'api',
        autoIssues: true,
        confirmPublic: false,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await service.settings(accountId, {
      projectId: '1001',
      service: 'api',
      autoIssues: true,
      confirmPublic: true,
    });
    await ensure();
    expect(await db.orm.public.GithubIssueLink.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 1,
    });
    const pending = await db.orm.public.GithubIssueLink.firstOrThrow();
    expect(pending.issueBody).not.toContain('raw log evidence');
    await service.processPending();
    await service.processPending();
    expect(client.createIssue).toHaveBeenCalledTimes(1);
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({
      issueNumber: 42,
      state: 'open',
    });
  });

  test('a retry adopts an issue GitHub accepted before the response was lost', async () => {
    await service.settings(accountId, {
      projectId: '1001',
      service: 'api',
      autoIssues: true,
      confirmPublic: true,
    });
    await db.transaction((tx) =>
      service.ensureInTx(tx, { projectId: '1001', item: item(), diagnosis }),
    );
    client.findIssueByMarker.mockResolvedValue({
      number: 43,
      url: 'https://github.com/team/api/issues/43',
    });
    await service.processPending();
    expect(client.createIssue).not.toHaveBeenCalled();
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({ issueNumber: 43 });
  });

  test('PR comments and desired issue state are idempotent', async () => {
    await service.settings(accountId, {
      projectId: '1001',
      service: 'api',
      autoIssues: true,
      confirmPublic: true,
    });
    await db.transaction((tx) =>
      service.ensureInTx(tx, { projectId: '1001', item: item(), diagnosis }),
    );
    await service.processPending();
    await db.transaction((tx) =>
      service.recordPrInTx(tx, '1001', 'work-1', {
        repo: 'team/api',
        number: 3,
        url: 'https://github.com/team/api/pull/3',
        branch: 'fix/work-1',
        headSha: 'a'.repeat(40),
      }),
    );
    await service.processPending();
    await service.processPending();
    expect(client.createComment).toHaveBeenCalledTimes(1);
    await service.setDesiredState('1001', 'incident-1', 'closed');
    await service.processPending();
    await service.processPending();
    expect(client.updateIssue).toHaveBeenCalledWith('team/api', 98765, 42, 'closed');
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({
      state: 'closed',
      desiredState: null,
      prNumber: 3,
    });
  });

  test('lost access blocks work and reconnection preserves the link', async () => {
    await service.settings(accountId, {
      projectId: '1001',
      service: 'api',
      autoIssues: true,
      confirmPublic: true,
    });
    await db.transaction((tx) =>
      service.ensureInTx(tx, { projectId: '1001', item: item(), diagnosis }),
    );
    await db.orm.public.GithubRepository.where({ id: repositoryId }).updateFirst({
      accessible: false,
    });
    await service.processPending();
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({ state: 'blocked' });
    await db.orm.public.GithubRepository.where({ id: repositoryId }).updateFirst({
      accessible: true,
    });
    await service.settings(accountId, {
      projectId: '1001',
      service: 'api',
      autoIssues: true,
      confirmPublic: true,
    });
    await service.processPending();
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({
      state: 'open',
      issueNumber: 42,
    });
  });

  test('work arriving during an App outage is stored as blocked and resumes after reconnection', async () => {
    await service.settings(accountId, {
      projectId: '1001',
      service: 'api',
      autoIssues: true,
      confirmPublic: true,
    });
    await db.orm.public.WorkItem.create({
      ...workItemData('1001', 'work-outage'),
      service: 'api',
      diagnosis: diagnosis as never,
    });
    await db.orm.public.GithubRepository.where({ id: repositoryId }).updateFirst({
      accessible: false,
    });
    await db.transaction((tx) =>
      service.ensureInTx(tx, {
        projectId: '1001',
        item: { ...item(), id: 'work-outage' },
        diagnosis,
      }),
    );
    expect(
      await db.orm.public.GithubIssueLink.where({
        projectId: '1001',
        workItemId: 'work-outage',
      }).first(),
    ).toMatchObject({ state: 'blocked' });
    expect(client.createIssue).not.toHaveBeenCalled();

    await db.orm.public.GithubRepository.where({ id: repositoryId }).updateFirst({
      accessible: true,
    });
    await service.settings(accountId, {
      projectId: '1001',
      service: 'api',
      autoIssues: true,
      confirmPublic: true,
    });
    await service.processPending();
    expect(
      await db.orm.public.GithubIssueLink.where({
        projectId: '1001',
        workItemId: 'work-outage',
      }).first(),
    ).toMatchObject({ state: 'open', issueNumber: 42 });
  });
});
