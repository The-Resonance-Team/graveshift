import { createHash } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { HttpClient } from '@nestjs/http-client';
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';

import { rootEnvSchema, type RootEnv } from '../../src/config/env.schema';
import { AuditRepo } from '../../src/audit/audit.repo';
import { GithubOauth } from '../../src/github/github-oauth';
import { GithubRepo } from '../../src/github/github.repo';
import { GithubConnectService } from '../../src/github/services/github-connect.service';
import { PrismaIdentityRepo } from '../../src/identity/repo/identity.repo';
import type { PrismaService } from '../../src/infra/prisma.service';
import { TEST_ROOT_ENV } from '../fakes/auth-test-config';
import { dbTestEnabled, openTestDatabase, resetDatabase } from './fixtures';

const rejects = (promise: PromiseLike<unknown>) => expect(Promise.resolve(promise));

describe.skipIf(!dbTestEnabled)('Project GitHub repository constraints', () => {
  let db: PrismaService;

  beforeAll(async () => {
    db = await openTestDatabase();
  });

  beforeEach(async () => {
    await resetDatabase(db);
    const first = await db.organization.create({ data: { name: 'First', slug: 'first' } });
    const second = await db.organization.create({ data: { name: 'Second', slug: 'second' } });
    await db.project.createMany({
      data: [
        { projectId: '1001', orgId: first.id, name: 'First', slug: 'first' },
        { projectId: '2001', orgId: second.id, name: 'Second', slug: 'second' },
      ],
    });
  });

  afterAll(async () => db?.onModuleDestroy());

  const repo = {
    githubId: '12345',
    installationId: '98765',
    fullName: 'example/repo',
    private: false,
  };

  test('a repository grant belongs to one Project, even when a repository is shared', async () => {
    const first = await db.githubRepository.create({ data: { ...repo, projectId: '1001' } });
    const second = await db.githubRepository.create({ data: { ...repo, projectId: '2001' } });
    expect(first.id).not.toBe(second.id);
    expect(first.accessible).toBe(false);
    await rejects(
      db.githubRepository.create({ data: { ...repo, projectId: '1001' } }),
    ).rejects.toBeDefined();
    await rejects(
      db.githubRepository.create({ data: { ...repo, projectId: '9999' } }),
    ).rejects.toBeDefined();
  });

  test('a service maps to one repository in the same Project', async () => {
    const first = await db.githubRepository.create({
      data: { ...repo, projectId: '1001', accessible: true },
    });
    await db.githubServiceLink.create({
      data: { projectId: '1001', service: 'api', repositoryId: first.id },
    });
    await rejects(
      db.githubServiceLink.create({
        data: { projectId: '1001', service: 'api', repositoryId: first.id },
      }),
    ).rejects.toBeDefined();
    await rejects(
      db.githubServiceLink.create({
        data: { projectId: '2001', service: 'api', repositoryId: first.id },
      }),
    ).rejects.toBeDefined();
  });

  test('automatic issues are opt-in and public repositories need confirmation', async () => {
    const first = await db.githubRepository.create({ data: { ...repo, projectId: '1001' } });
    expect(first.autoIssues).toBe(false);
    expect(first.publicConfirmed).toBe(false);
    await rejects(
      db.githubRepository.update({ where: { id: first.id }, data: { autoIssues: true } }),
    ).rejects.toBeDefined();
    const confirmed = await db.githubRepository.update({
      where: { id: first.id },
      data: { publicConfirmed: true, autoIssues: true },
    });
    expect(confirmed.autoIssues).toBe(true);
    const privateRepo = await db.githubRepository.create({
      data: { ...repo, githubId: '12346', private: true, projectId: '1001', autoIssues: true },
    });
    expect(privateRepo.autoIssues).toBe(true);
    await rejects(
      db.githubRepository.update({ where: { id: privateRepo.id }, data: { private: false } }),
    ).rejects.toBeDefined();
    await rejects(
      db.githubRepository.update({ where: { id: first.id }, data: { publicConfirmed: false } }),
    ).rejects.toBeDefined();
  });

  test('lost access does not delete the repository or its service mapping', async () => {
    const first = await db.githubRepository.create({
      data: { ...repo, projectId: '1001', accessible: true },
    });
    await db.githubServiceLink.create({
      data: { projectId: '1001', service: 'api', repositoryId: first.id },
    });
    const store = new GithubRepo(db, new AuditRepo(db));
    expect(await store.forService('1001', 'api')).toMatchObject({ githubId: repo.githubId });
    expect(await store.forService('2001', 'api')).toBeUndefined();
    expect(await store.forService('1001', 'other')).toBeUndefined();
    await db.githubRepository.update({ where: { id: first.id }, data: { accessible: false } });
    expect((await store.forService('1001', 'api'))?.accessible).toBe(false);
    const link = await db.githubServiceLink.findUniqueOrThrow({
      where: { projectId_service: { projectId: '1001', service: 'api' } },
      include: { repository: true },
    });
    expect(link.repository.accessible).toBe(false);
    expect(link.repository.githubId).toBe(repo.githubId);
  });

  test('authorization state is Project-bound, replaceable and consumed at most once', async () => {
    const account = await db.account.create({
      data: {
        email: 'github-state@example.test',
        passwordHash: 'fixture',
        mustChangePassword: false,
      },
    });
    const store = new GithubRepo(db, new AuditRepo(db));
    const state = {
      stateHash: 'a'.repeat(64),
      accountId: account.id,
      projectId: '1001',
      installationId: repo.installationId,
      fullName: repo.fullName,
      service: 'api',
      verifier: 'test-verifier-only',
      expiresAt: new Date('2026-11-30T09:10:00.000Z'),
    };
    await store.saveState(state);
    await store.saveState({ ...state, stateHash: 'b'.repeat(64) });
    const now = new Date('2026-11-30T09:05:00.000Z');
    expect(await store.consumeState(state.stateHash, now)).toBeUndefined();
    const attempts = await Promise.all([
      store.consumeState('b'.repeat(64), now),
      store.consumeState('b'.repeat(64), now),
    ]);
    expect(attempts.filter(Boolean)).toHaveLength(1);
    expect(attempts.find(Boolean)).toMatchObject({ accountId: account.id, projectId: '1001' });
    await store.saveState(state);
    expect(await store.consumeState(state.stateHash, state.expiresAt)).toBeUndefined();
  });

  test('linking checks current membership and cannot silently remap a service', async () => {
    const account = await db.account.create({
      data: { email: 'link@example.test', passwordHash: 'fixture', mustChangePassword: false },
    });
    const project = await db.project.findUniqueOrThrow({ where: { projectId: '1001' } });
    await db.membership.create({
      data: { accountId: account.id, orgId: project.orgId, role: 'member' },
    });
    const store = new GithubRepo(db, new AuditRepo(db));
    const identity = new PrismaIdentityRepo(db);
    const state = {
      stateHash: 'a'.repeat(64),
      accountId: account.id,
      projectId: project.projectId,
      installationId: repo.installationId,
      fullName: repo.fullName,
      service: 'api',
      verifier: 'test-verifier-only',
      expiresAt: new Date('2026-11-30T09:10:00.000Z'),
    };
    const authorize = (tx: Parameters<PrismaIdentityRepo['lockMemberProject']>[0]) =>
      identity.lockMemberProject(tx, state.accountId, state.projectId);
    await store.link(state, repo, authorize);
    expect(await store.forService('1001', 'api')).toMatchObject({ githubId: repo.githubId });
    await expect(
      store.link(state, { ...repo, githubId: 'different' }, authorize),
    ).rejects.toMatchObject({
      status: 409,
    });
    await db.membership.delete({
      where: { accountId_orgId: { accountId: account.id, orgId: project.orgId } },
    });
    await expect(store.link(state, repo, authorize)).rejects.toMatchObject({ status: 403 });
    expect(await db.githubRepository.count()).toBe(1);
  });

  test('a member links only after a one-use PKCE GitHub user authorization', async () => {
    const account = await db.account.create({
      data: { email: 'oauth@example.test', passwordHash: 'fixture', mustChangePassword: false },
    });
    const project = await db.project.findUniqueOrThrow({ where: { projectId: '1001' } });
    await db.membership.create({
      data: { accountId: account.id, orgId: project.orgId, role: 'member' },
    });
    const env = rootEnvSchema.parse({
      ...TEST_ROOT_ENV,
      GRAVESHIFT_GITHUB_CLIENT_ID: 'fixture-client',
      GRAVESHIFT_GITHUB_CLIENT_SECRET: 'fixture-secret',
      GRAVESHIFT_GITHUB_CALLBACK_URL: 'https://test.example/api/github/callback',
    });
    const calls: string[] = [];
    const fetcher: typeof fetch = Object.assign(
      async (input: Parameters<typeof fetch>[0]) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('/applications/')) return new Response(null, { status: 204 });
        return url.startsWith('https://github.com/')
          ? Response.json({ access_token: 'ghu_fixture', token_type: 'bearer' })
          : Response.json({
              repositories: [
                {
                  id: 12345,
                  full_name: repo.fullName,
                  private: false,
                  permissions: { push: true },
                },
              ],
            });
      },
      { preconnect: fetch.preconnect },
    );
    const config = new ConfigService<RootEnv, true>(env);
    const oauth = new GithubOauth(
      new HttpClient({ baseUrl: 'https://github.com', fetch: fetcher }),
      new HttpClient({ baseUrl: 'https://api.github.com', fetch: fetcher }),
      config,
    );
    const store = new GithubRepo(db, new AuditRepo(db));
    const connect = new GithubConnectService(store, oauth, new PrismaIdentityRepo(db), config);
    const started = await connect.start(account.id, {
      projectId: project.projectId,
      installationId: repo.installationId,
      fullName: repo.fullName,
      service: 'api',
    });
    const url = new URL(started.authorizationUrl);
    const state = url.searchParams.get('state');
    if (!state) throw new Error('Missing state');
    const saved = await db.githubAuthState.findUniqueOrThrow({
      where: { stateHash: createHash('sha256').update(state).digest('hex') },
    });
    expect(url.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(saved.verifier).digest('base64url'),
    );
    expect(started.authorizationUrl).not.toContain('fixture-secret');
    expect(await connect.finish({ state, code: 'fixture-code' })).toEqual({ connected: true });
    expect(await store.forService(project.projectId, 'api')).toMatchObject({
      githubId: '12345',
      installationId: repo.installationId,
      fullName: repo.fullName,
    });
    expect(calls).toHaveLength(3);
    await expect(connect.finish({ state, code: 'fixture-code' })).rejects.toMatchObject({
      status: 403,
    });
    expect(calls).toHaveLength(3);
  });

  test('an audit failure rolls back both repository and service link', async () => {
    const account = await db.account.create({
      data: { email: 'audit@example.test', passwordHash: 'fixture', mustChangePassword: false },
    });
    const project = await db.project.findUniqueOrThrow({ where: { projectId: '1001' } });
    await db.membership.create({
      data: { accountId: account.id, orgId: project.orgId, role: 'owner' },
    });
    const audit = new AuditRepo(db);
    const append = spyOn(audit, 'appendInTx').mockRejectedValueOnce(new Error('audit unavailable'));
    const identity = new PrismaIdentityRepo(db);
    const store = new GithubRepo(db, audit);
    try {
      await expect(
        store.link(
          {
            stateHash: 'a'.repeat(64),
            accountId: account.id,
            projectId: project.projectId,
            installationId: repo.installationId,
            fullName: repo.fullName,
            service: 'api',
            verifier: 'fixture',
            expiresAt: new Date('2026-11-30T09:10:00.000Z'),
          },
          repo,
          (tx) => identity.lockMemberProject(tx, account.id, project.projectId),
        ),
      ).rejects.toThrow('audit unavailable');
    } finally {
      append.mockRestore();
    }
    expect(await db.githubRepository.count()).toBe(0);
    expect(await db.githubServiceLink.count()).toBe(0);
  });
});
