import { all } from '@prisma/orm-postgres/orm-client';
import { createInMemoryPublisher } from '@graveshift/events/testing';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import request from 'supertest';

import { authConfig } from '../../src/auth/auth.config';
import { CREDENTIAL_REPO, EVENT_PUBLISHER } from '../../src/auth/auth.types';
import { expandScopes } from '../../src/auth/scopes';
import { PrismaCredentialRepo } from '../../src/auth/repo/credential.repo';
import { configureApp } from '../../src/app.factory';
import { AppModule } from '../../src/app.module';
import { AUDIT_READER, AUDIT_SINK } from '../../src/audit/audit.sink';
import { AuditRepo } from '../../src/audit/audit.repo';
import { bootConfig } from '../../src/config/boot.config';
import { IDENTITY_REPO } from '../../src/identity/identity.types';
import { PrismaIdentityRepo } from '../../src/identity/repo/identity.repo';
import type { PrismaService } from '../../src/infra/prisma.service';
import { TEST_CONFIG, testBootConfig } from '../fakes/auth-test-config';
import { dbTestEnabled, openTestDatabase, resetDatabase } from './fixtures';

const SHA = 'a'.repeat(40);
const STARTED = '2026-11-22T07:00:00.000Z';

describe.skipIf(!dbTestEnabled)('v3 deployment HTTP with real stores', () => {
  let db: PrismaService;
  let audit: AuditRepo;
  let app: INestApplication | undefined;

  beforeAll(async () => {
    db = await openTestDatabase();
    audit = new AuditRepo(db);
  });

  beforeEach(async () => {
    await resetDatabase(db);
    await db.orm.public.Organization.where(all()).deleteAll();
  });

  afterAll(async () => db.onModuleDestroy());

  async function boot() {
    const org = await db.orm.public.Organization.create({ name: 'Alpha', slug: 'alpha' });
    await db.orm.public.Project.create({
      projectId: '1001',
      orgId: org.id,
      name: 'First',
      slug: 'first',
    });
    const identity = new PrismaIdentityRepo(db);
    await identity.addOAuthClient({
      clientId: 'real-client',
      secretHash: 'test-hash-only',
      orgId: org.id,
      projectId: '1001',
      scopes: expandScopes(['project:write', 'project:read']),
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(bootConfig.KEY)
      .useValue(await testBootConfig())
      .overrideProvider(authConfig.KEY)
      .useValue(TEST_CONFIG)
      .overrideProvider(CREDENTIAL_REPO)
      .useValue(new PrismaCredentialRepo(db, audit))
      .overrideProvider(EVENT_PUBLISHER)
      .useValue(createInMemoryPublisher())
      .overrideProvider(IDENTITY_REPO)
      .useValue(identity)
      .overrideProvider(AUDIT_SINK)
      .useValue(audit)
      .overrideProvider(AUDIT_READER)
      .useValue(audit)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    const token = await moduleRef.get(JwtService).signAsync(
      { sub: 'real-client', projectId: '1001', scope: ['project:write', 'project:read'] },
      {
        secret: TEST_CONFIG.jwtSecret,
        issuer: TEST_CONFIG.jwtIssuer,
        audience: TEST_CONFIG.jwtAudience,
        algorithm: 'HS256',
        expiresIn: 3600,
      },
    );
    const runningApp = app;
    if (runningApp === undefined) throw new Error('Test application did not boot');
    return { org, identity, token, close: () => runningApp.close() };
  }

  test('concurrent redeploys append one row and one audit entry', async () => {
    const { org, token, close } = await boot();
    const running = app;
    if (running === undefined) throw new Error('Test application did not boot');
    try {
      const route = `/api/organizations/${org.id}/projects/1001/deployments`;
      const responses = await Promise.all(
        [0, 1].map(() =>
          request(running.getHttpServer())
            .post(route)
            .set('authorization', `Bearer ${token}`)
            .send({
              deploymentId: SHA,
              title: 'ci-deploy',
              environment: 'production',
              dateStarted: STARTED,
            }),
        ),
      );
      expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
      expect(
        await db.orm.public.Deploy.where({ projectId: '1001', deploymentId: SHA }).aggregate(
          (a) => ({
            total: a.count(),
          }),
        ),
      ).toEqual({ total: 1 });
      expect(
        await db.orm.public.AuditEntry.where({
          projectId: '1001',
          eventType: 'deploy.created',
        }).aggregate((a) => ({ total: a.count() })),
      ).toEqual({ total: 1 });
      const stored = await db.orm.public.Deploy.where({ deploymentId: SHA }).firstOrThrow();
      expect(String(stored.title)).toBe('ci-deploy');
      expect(String(stored.deploymentId)).toBe(SHA);
    } finally {
      await close();
    }
  });

  test('a cross-Organization Project cannot be used through the Deployment routes', async () => {
    const { org, token, close } = await boot();
    const running = app;
    if (running === undefined) throw new Error('Test application did not boot');
    try {
      // A real Organization and Project in the database, outside the client's Organization.
      const foreign = await db.orm.public.Organization.create({ name: 'Beta', slug: 'beta' });
      await db.orm.public.Project.create({
        projectId: '2001',
        orgId: foreign.id,
        name: 'Foreign',
        slug: 'foreign',
      });

      const ownOrgRoute = `/api/organizations/${org.id}/projects/2001/deployments`;
      const foreignOrgRoute = `/api/organizations/${foreign.id}/projects/2001/deployments`;
      const posted = {
        deploymentId: 'b'.repeat(40),
        title: 'cross-org',
        environment: 'production',
        dateStarted: STARTED,
      };

      await request(running.getHttpServer())
        .get(ownOrgRoute)
        .set('authorization', `Bearer ${token}`)
        .expect(403);
      await request(running.getHttpServer())
        .post(ownOrgRoute)
        .set('authorization', `Bearer ${token}`)
        .send(posted)
        .expect(403);
      await request(running.getHttpServer())
        .get(foreignOrgRoute)
        .set('authorization', `Bearer ${token}`)
        .expect(403);
      await request(running.getHttpServer())
        .post(foreignOrgRoute)
        .set('authorization', `Bearer ${token}`)
        .send(posted)
        .expect(403);

      expect(await db.orm.public.Deploy.aggregate((a) => ({ total: a.count() }))).toEqual({
        total: 0,
      });
      expect(await db.orm.public.AuditEntry.aggregate((a) => ({ total: a.count() }))).toEqual({
        total: 0,
      });
    } finally {
      await close();
    }
  });
});
