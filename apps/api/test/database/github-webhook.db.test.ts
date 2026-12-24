import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import { rootEnvSchema } from '../../src/config/env.schema';
import { AuditRepo } from '../../src/audit/audit.repo';
import { GithubWebhookRepo } from '../../src/github/github-webhook.repo';
import { GithubWebhookService } from '../../src/github/services/github-webhook.service';
import { HauntingRepo } from '../../src/hauntings/haunting.repo';
import { HAUNTING_FIXTURE } from '../../src/hauntings/testing/haunting.fixture';
import type { PrismaService } from '../../src/infra/prisma.service';
import { TEST_ROOT_ENV } from '../fakes/auth-test-config';
import { dbTestEnabled, openTestDatabase, resetDatabase, workItemData } from './fixtures';

const secret = 'webhook-database-test-secret-32chars';
const deliveryId = '123e4567-e89b-42d3-a456-426614174000';
const env = rootEnvSchema.parse({ ...TEST_ROOT_ENV, GRAVESHIFT_GITHUB_WEBHOOK_SECRET: secret });

describe.skipIf(!dbTestEnabled)('GitHub webhook inbox', () => {
  let db: PrismaService;
  let service: GithubWebhookService;
  let repositoryId: string;

  beforeAll(async () => {
    db = await openTestDatabase();
  });

  beforeEach(async () => {
    await resetDatabase(db);
    const org = await db.orm.public.Organization.create({ name: 'Hooks', slug: 'hooks' });
    await db.orm.public.Project.create({
      projectId: '1001',
      orgId: org.id,
      name: 'Hooks',
      slug: 'hooks',
    });
    await db.orm.public.WorkItem.create(workItemData('1001', 'work-1'));
    const repository = await db.orm.public.GithubRepository.create({
      projectId: '1001',
      githubId: '12345',
      installationId: '98765',
      fullName: 'team/api',
      private: true,
      accessible: true,
    });
    repositoryId = repository.id;
    await db.orm.public.GithubServiceLink.create({
      projectId: '1001',
      service: 'api',
      repositoryId,
    });
    await db.orm.public.GithubIssueLink.create({
      projectId: '1001',
      workItemId: 'work-1',
      repositoryId,
      incidentId: 'haunting-1',
      marker: 'graveshift:fixture',
      issueTitle: 'Fixture issue',
      issueBody: 'Fixture body',
      issueNumber: 42,
      issueUrl: 'https://github.com/team/api/issues/42',
      state: 'open',
      prNumber: 3,
      prUrl: 'https://github.com/team/api/pull/3',
    });
    const audit = new AuditRepo(db);
    await new HauntingRepo(db, audit).upsert('1001', 'seed-event', {
      ...HAUNTING_FIXTURE,
      detections: HAUNTING_FIXTURE.detections.map((entry) => ({ ...entry, projectId: '1001' })),
    });
    service = new GithubWebhookService(new GithubWebhookRepo(db, audit), new ConfigService(env));
  });

  afterAll(async () => db?.onModuleDestroy());

  const deliver = async (payload: object, event: string, action: string, id = deliveryId) => {
    const rawBody = Buffer.from(JSON.stringify(payload));
    return service.handle({
      rawBody,
      deliveryId: id,
      event,
      action,
      signature: 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'),
    });
  };

  test('issue close updates only sync metadata and replay is accepted once', async () => {
    const payload = {
      repository: { id: 12345, full_name: 'team/api' },
      issue: { number: 42, state: 'closed' },
      labels: [{ name: 'grave:code_bug' }],
    };
    await expect(deliver(payload, 'issues', 'closed')).resolves.toEqual({
      received: true,
      duplicate: false,
    });
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({ state: 'closed' });
    expect(await db.orm.public.Haunting.firstOrThrow()).toMatchObject({ state: 'diagnosed' });
    const audits = await db.orm.public.AuditEntry.aggregate((a) => ({ total: a.count() }));
    await expect(deliver(payload, 'issues', 'closed')).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(await db.orm.public.AuditEntry.aggregate((a) => ({ total: a.count() }))).toEqual(audits);
    expect(await db.orm.public.Haunting.firstOrThrow()).toMatchObject({ state: 'diagnosed' });
  });

  test('an unlinked issue and grave labels never cause an action', async () => {
    await deliver(
      {
        repository: { id: 12345, full_name: 'team/api' },
        issue: { number: 99, state: 'closed' },
        labels: [{ name: 'grave:code_bug' }],
      },
      'issues',
      'closed',
    );
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({ state: 'open' });
    expect(await db.orm.public.Haunting.firstOrThrow()).toMatchObject({ state: 'diagnosed' });
  });

  test('a merged pull request does not close the issue or resolve the Haunting', async () => {
    await deliver(
      {
        repository: { id: 12345, full_name: 'team/api' },
        pull_request: {
          number: 3,
          merged: true,
          html_url: 'https://github.com/team/api/pull/3',
        },
      },
      'pull_request',
      'closed',
    );
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({
      state: 'open',
      prMergedAt: expect.any(Date),
    });
    expect(await db.orm.public.Haunting.firstOrThrow()).toMatchObject({ state: 'diagnosed' });
  });

  test('repository removal stops access and retains history', async () => {
    await deliver(
      {
        installation: { id: 98765 },
        repositories_removed: [{ id: 12345, full_name: 'team/api' }],
      },
      'installation_repositories',
      'removed',
    );
    expect(await db.orm.public.GithubRepository.firstOrThrow()).toMatchObject({
      accessible: false,
    });
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({ issueNumber: 42 });
    expect(await db.orm.public.GithubServiceLink.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 1,
    });
  });

  test('App suspension stops access and retains the issue link', async () => {
    await deliver({ installation: { id: 98765 } }, 'installation', 'suspend');
    expect(await db.orm.public.GithubRepository.firstOrThrow()).toMatchObject({
      accessible: false,
    });
    expect(await db.orm.public.GithubIssueLink.firstOrThrow()).toMatchObject({ issueNumber: 42 });
  });

  test('a delivery id cannot be reused with another payload', async () => {
    const payload = {
      repository: { id: 12345, full_name: 'team/api' },
      issue: { number: 42, state: 'closed' },
    };
    await deliver(payload, 'issues', 'closed');
    await expect(
      deliver({ ...payload, issue: { number: 42, state: 'open' } }, 'issues', 'reopened'),
    ).rejects.toMatchObject({ status: 409 });
  });
});
