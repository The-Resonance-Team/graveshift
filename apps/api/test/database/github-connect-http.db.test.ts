import { all } from '@prisma/orm-postgres/orm-client';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import request from 'supertest';

import { authConfig } from '../../src/auth/auth.config';
import { AuditRepo } from '../../src/audit/audit.repo';
import { AUDIT_SINK } from '../../src/audit/audit.sink';
import { rootEnvSchema } from '../../src/config/env.schema';
import { GithubConnectController } from '../../src/github/controllers/github-connect.controller';
import { GithubOauth } from '../../src/github/github-oauth';
import { GithubRepo } from '../../src/github/github.repo';
import { noGithubSync } from '../../src/github/testing/github-sync.fixture';
import { GithubSyncService } from '../../src/github/services/github-sync.service';
import { GithubConnectService } from '../../src/github/services/github-connect.service';
import { AccountAuthGuard } from '../../src/identity/guards/account-auth.guard';
import { ACCOUNT_JWT_AUDIENCE, IDENTITY_REPO } from '../../src/identity/identity.types';
import { PrismaIdentityRepo } from '../../src/identity/repo/identity.repo';
import { PrismaService } from '../../src/infra/prisma.service';
import { TEST_CONFIG, TEST_ROOT_ENV } from '../fakes/auth-test-config';
import { dbTestEnabled, openTestDatabase, resetDatabase } from './fixtures';

describe.skipIf(!dbTestEnabled)('GitHub Account authorization over HTTP', () => {
  let db: PrismaService;
  let app: INestApplication;
  let token: string;
  const verify = mock(async () => ({
    githubId: '12345',
    installationId: '98765',
    fullName: 'example/repo',
    private: false,
  }));
  const body = {
    projectId: '1001',
    installationId: '98765',
    fullName: 'example/repo',
    service: 'api',
  };

  beforeAll(async () => {
    db = await openTestDatabase();
    const env = rootEnvSchema.parse({
      ...TEST_ROOT_ENV,
      GRAVESHIFT_GITHUB_CLIENT_ID: 'fixture-client',
      GRAVESHIFT_GITHUB_CLIENT_SECRET: 'fixture-secret',
      GRAVESHIFT_GITHUB_CALLBACK_URL: 'https://test.example/api/github/callback',
    });
    const moduleRef = await Test.createTestingModule({
      controllers: [GithubConnectController],
      providers: [
        GithubConnectService,
        GithubRepo,
        AccountAuthGuard,
        Reflector,
        JwtService,
        { provide: PrismaService, useValue: db },
        { provide: AUDIT_SINK, useValue: new AuditRepo(db) },
        { provide: IDENTITY_REPO, useValue: new PrismaIdentityRepo(db) },
        { provide: GithubOauth, useValue: { verify } },
        { provide: GithubSyncService, useValue: noGithubSync },
        { provide: authConfig.KEY, useValue: TEST_CONFIG },
        { provide: ConfigService, useValue: new ConfigService(env) },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, errorHttpStatusCode: 422 }),
    );
    await app.init();
  });

  beforeEach(async () => {
    verify.mockClear();
    await resetDatabase(db);
    const account = await db.orm.public.Account.create({
      email: 'member@example.test',
      passwordHash: 'fixture',
      mustChangePassword: false,
    });
    const org = await db.orm.public.Organization.create({ name: 'Org', slug: 'org' });
    await db.orm.public.Membership.create({ accountId: account.id, orgId: org.id, role: 'member' });
    await db.orm.public.Project.create({
      projectId: '1001',
      orgId: org.id,
      name: 'Project',
      slug: 'project',
    });
    token = await app.get(JwtService).signAsync(
      { sub: account.id },
      {
        secret: TEST_CONFIG.jwtSecret,
        issuer: TEST_CONFIG.jwtIssuer,
        audience: ACCOUNT_JWT_AUDIENCE,
        algorithm: 'HS256',
        expiresIn: 3600,
      },
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    else await db?.onModuleDestroy();
  });

  test('lists Project repository links with settings and rejects foreign or malformed requests', async () => {
    await request(app.getHttpServer()).get('/api/github/repositories?projectId=1001').expect(401);
    await request(app.getHttpServer())
      .get('/api/github/repositories?projectId=foreign')
      .set('authorization', `Bearer ${token}`)
      .expect(422);
    await request(app.getHttpServer())
      .get('/api/github/repositories?projectId=9999')
      .set('authorization', `Bearer ${token}`)
      .expect(403);

    const repository = await db.orm.public.GithubRepository.create({
      projectId: '1001',
      githubId: '12345',
      installationId: '98765',
      fullName: 'example/repo',
      private: false,
      accessible: false,
      autoIssues: true,
      publicConfirmed: true,
    });
    await db.orm.public.GithubServiceLink.create({
      projectId: '1001',
      service: 'api',
      repositoryId: repository.id,
    });
    const response = await request(app.getHttpServer())
      .get('/api/github/repositories?projectId=1001')
      .set('authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual([
      {
        service: 'api',
        repository: {
          id: repository.id,
          githubId: '12345',
          installationId: '98765',
          fullName: 'example/repo',
          private: false,
          accessible: false,
          autoIssues: true,
          publicConfirmed: true,
        },
      },
    ]);
  });

  test('requires an Account and rejects a foreign Project before starting', async () => {
    await request(app.getHttpServer()).post('/api/github/connect').send(body).expect(401);
    await request(app.getHttpServer())
      .post('/api/github/connect')
      .set('authorization', `Bearer ${token}`)
      .send({ ...body, projectId: '9999' })
      .expect(403);
    expect(await db.orm.public.GithubAuthState.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 0,
    });
    expect(verify).not.toHaveBeenCalled();
  });

  test.each([undefined, 'https://github.com/login/oauth'])(
    'a member can complete one verified authorization with issuer %# but cannot replay it',
    async (iss) => {
      const start = await request(app.getHttpServer())
        .post('/api/github/connect')
        .set('authorization', `Bearer ${token}`)
        .send(body)
        .expect(200);
      expect(start.headers['cache-control']).toBe('no-store');
      const url = new URL(start.body.authorizationUrl);
      const state = url.searchParams.get('state');
      if (!state) throw new Error('Missing state');
      const callback = await request(app.getHttpServer())
        .get('/api/github/callback')
        .query({ state, code: 'fixture-code', ...(iss === undefined ? {} : { iss }) })
        .expect(200);
      expect(callback.body).toEqual({ connected: true });
      expect(callback.headers['cache-control']).toBe('no-store');
      expect(callback.headers['referrer-policy']).toBe('no-referrer');
      expect(
        await db.orm.public.GithubRepository.where({
          projectId: '1001',
          accessible: true,
        }).aggregate((a) => ({ total: a.count() })),
      ).toEqual({ total: 1 });
      await request(app.getHttpServer())
        .get('/api/github/callback')
        .query({ state, code: 'fixture-code' })
        .expect(403);
      expect(verify).toHaveBeenCalledTimes(1);
    },
  );

  test('rejects a foreign issuer before consuming state or calling GitHub', async () => {
    const start = await request(app.getHttpServer())
      .post('/api/github/connect')
      .set('authorization', `Bearer ${token}`)
      .send(body)
      .expect(200);
    const state = new URL(start.body.authorizationUrl).searchParams.get('state');
    if (!state) throw new Error('Missing state');
    await request(app.getHttpServer())
      .get('/api/github/callback')
      .query({ state, code: 'fixture-code', iss: 'https://foreign.example' })
      .expect(422);
    expect(await db.orm.public.GithubAuthState.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 1,
    });
    expect(verify).not.toHaveBeenCalled();
    expect(await db.orm.public.GithubRepository.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 0,
    });
  });

  test('revoking membership before the callback prevents any GitHub access or link', async () => {
    const start = await request(app.getHttpServer())
      .post('/api/github/connect')
      .set('authorization', `Bearer ${token}`)
      .send(body)
      .expect(200);
    const state = new URL(start.body.authorizationUrl).searchParams.get('state');
    if (!state) throw new Error('Missing state');
    await db.orm.public.Membership.where(all()).deleteAll();
    await request(app.getHttpServer())
      .get('/api/github/callback')
      .query({ state, code: 'fixture-code' })
      .expect(403);
    expect(verify).not.toHaveBeenCalled();
    expect(await db.orm.public.GithubRepository.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 0,
    });
  });
});
