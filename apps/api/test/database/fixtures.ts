import { createSubtasks } from '@graveshift/core';
import type { AggregateSelector } from '@prisma/orm-family-sql/orm-client';

import { PrismaService } from '../../src/infra/prisma.service';
import { assertTestDatabase } from './guard';

export const FIXTURE_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const FIXTURE_AT = '2026-11-21T07:00:00.000+07:00';
export const dbTestEnabled = process.env.GRAVESHIFT_DB_TEST === '1' && !process.env.CI;
const ownedClients = new WeakSet<PrismaService>();

type Countable = {
  aggregate(
    fn: (agg: { count(): AggregateSelector<number> }) => { total: AggregateSelector<number> },
  ): Promise<{ total: number }>;
};

/** Prisma 8 has no collection-level count(); aggregate gives the typed total. */
export function countRows(collection: Countable): Promise<number> {
  return collection.aggregate((agg) => ({ total: agg.count() })).then((result) => result.total);
}

export const OWNED_MODELS = [
  {
    key: 'auditEntry',
    table: 'audit_entries',
    count: (db: PrismaService) => countRows(db.orm.public.AuditEntry),
  },
  {
    key: 'actionClaim',
    table: 'action_claims',
    count: (db: PrismaService) => countRows(db.orm.public.ActionClaim),
  },
  {
    key: 'fixAttempt',
    table: 'fix_attempts',
    count: (db: PrismaService) => countRows(db.orm.public.FixAttempt),
  },
  {
    key: 'workCommand',
    table: 'work_commands',
    count: (db: PrismaService) => countRows(db.orm.public.WorkCommand),
  },
  {
    key: 'credential',
    table: 'credentials',
    count: (db: PrismaService) => countRows(db.orm.public.Credential),
  },
  {
    key: 'haunting',
    table: 'hauntings',
    count: (db: PrismaService) => countRows(db.orm.public.Haunting),
  },
  {
    key: 'workItem',
    table: 'work_items',
    count: (db: PrismaService) => countRows(db.orm.public.WorkItem),
  },
  {
    key: 'deploy',
    table: 'deploys',
    count: (db: PrismaService) => countRows(db.orm.public.Deploy),
  },
  {
    key: 'githubServiceLink',
    table: 'github_service_links',
    count: (db: PrismaService) => countRows(db.orm.public.GithubServiceLink),
  },
  {
    key: 'githubRepository',
    table: 'github_repositories',
    count: (db: PrismaService) => countRows(db.orm.public.GithubRepository),
  },
  {
    key: 'githubAuthState',
    table: 'github_auth_states',
    count: (db: PrismaService) => countRows(db.orm.public.GithubAuthState),
  },
  {
    key: 'githubIssueLink',
    table: 'github_issue_links',
    count: (db: PrismaService) => countRows(db.orm.public.GithubIssueLink),
  },
  {
    key: 'githubWebhookDelivery',
    table: 'github_webhook_deliveries',
    count: (db: PrismaService) =>
      db.orm.public.GithubWebhookDelivery.aggregate((a) => ({ total: a.count() })).then(
        (r) => r.total,
      ),
  },
] as const satisfies readonly {
  key: string;
  table: string;
  count: (db: PrismaService) => Promise<number>;
}[];

export function testDatabaseUrl(): string {
  return assertTestDatabase({
    url: process.env.DATABASE_URL,
    runId: process.env.GRAVESHIFT_DB_TEST_ID,
    optIn: process.env.GRAVESHIFT_DB_TEST,
    ci: process.env.CI,
  });
}

export async function openTestDatabase(): Promise<PrismaService> {
  testDatabaseUrl();
  const db = new PrismaService();
  ownedClients.add(db);
  return db;
}

/** Identity rows are not in OWNED_MODELS: OAuth tests seed clients and grants per suite. */
export async function clearIdentity(db: PrismaService): Promise<void> {
  await db.client.execute(db.client.raw.sql`DELETE FROM "oauth_clients"`.affectedCount().build());
  await db.client.execute(db.client.raw.sql`DELETE FROM "projects"`.affectedCount().build());
  await db.client.execute(db.client.raw.sql`DELETE FROM "memberships"`.affectedCount().build());
  await db.client.execute(db.client.raw.sql`DELETE FROM "daemon_grants"`.affectedCount().build());
  await db.client.execute(db.client.raw.sql`DELETE FROM "organizations"`.affectedCount().build());
  await db.client.execute(db.client.raw.sql`DELETE FROM "accounts"`.affectedCount().build());
}

export async function resetDatabase(db: PrismaService): Promise<void> {
  testDatabaseUrl();
  if (!ownedClients.has(db))
    throw new Error('Refusing to reset a client outside the local fixture.');
  await db.client.execute(
    db.client.raw
      .sql`TRUNCATE TABLE "audit_entries", "action_claims", "fix_attempts", "work_commands", "credentials", "hauntings", "work_items", "deploys", "github_service_links", "github_repositories", "github_auth_states", "github_issue_links", "github_webhook_deliveries" RESTART IDENTITY`
      .affectedCount()
      .build(),
  );
  await clearIdentity(db);
}

export async function modelCounts(db: PrismaService): Promise<Record<string, number>> {
  const counts = await Promise.all(
    OWNED_MODELS.map(async (model) => [model.key, await model.count(db)]),
  );
  return Object.fromEntries(counts);
}

export function workItemData(projectId = 'project-1', id = 'work-1') {
  return {
    id,
    projectId,
    title: 'Fixture work',
    description: '',
    successCriteria: ['The fixture completes'],
    subtasks: createSubtasks([]),
    status: 'todo' as const,
    priority: 'medium' as const,
    assignee: 'needs_agent_fixture',
    reporter: 'fixture',
    labels: [],
    team: 'fixture',
    watchers: [],
    severity: 'warning' as const,
    service: 'fixture',
    diagnosisRef: 'diagnosis-1',
    fixPriority: 0,
  };
}
