import { all } from '@prisma/orm-postgres/orm-client';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import { AuditRepo } from '../../src/audit/audit.repo';
import { DeployRepo } from '../../src/deploys/deploy.repo';
import type { PrismaService } from '../../src/infra/prisma.service';
import { dbTestEnabled, openTestDatabase, resetDatabase } from './fixtures';

const SHA = 'a'.repeat(40);

describe.skipIf(!dbTestEnabled)('Deployment closure is Environment-scoped', () => {
  let db: PrismaService;
  let audit: AuditRepo;

  beforeAll(async () => {
    db = await openTestDatabase();
    audit = new AuditRepo(db);
  });

  beforeEach(async () => {
    await resetDatabase(db);
    await db.orm.public.Organization.where(all()).deleteAll();
  });

  afterAll(async () => db.onModuleDestroy());

  test('closeFirst touches only the SHA in the named Environment', async () => {
    const org = await db.orm.public.Organization.create({ name: 'Alpha', slug: 'alpha' });
    await db.orm.public.Project.create({
      projectId: '1001',
      orgId: org.id,
      name: 'First',
      slug: 'first',
    });
    const data = {
      projectId: '1001',
      deploymentId: SHA,
      title: 'deploy',
      dateStarted: new Date(),
    };
    await db.orm.public.Deploy.create({ ...data, environment: 'production' });
    await db.orm.public.Deploy.create({ ...data, environment: 'staging' });
    const repo = new DeployRepo(db, audit);
    expect(await repo.closeFirst('1001', SHA, 'production')).toBe(true);
    expect(await repo.listClosed('1001')).toEqual([
      { deploymentId: SHA, environment: 'production' },
    ]);
    const open = await db.orm.public.Deploy.where({
      projectId: '1001',
      deploymentId: SHA,
      closedAt: null,
    }).all();
    expect(open.map((row) => String(row.environment))).toEqual(['staging']);
  });
});
