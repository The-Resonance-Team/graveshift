import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, test } from 'bun:test';
import type { AuditDraft } from '@graveshift/core';

import { AuditRepo } from '../../src/audit/audit.repo';
import { PrismaCredentialRepo } from '../../src/auth/repo/credential.repo';
import { CredentialService } from '../../src/auth/services/credential.service';
import { CreateCredentialDto } from '../../src/auth/dto/create-credential.dto';
import type { AuditTransaction } from '../../src/audit/audit.sink';
import { PrismaService } from '../../src/infra/prisma.service';
import { TEST_CONFIG } from '../fakes/auth-test-config';
import { testDatabaseUrl } from './fixtures';

// Uses the same isolated-run guard as every other database test. The harness
// gives each run a unique database name.
testDatabaseUrl();
const first = new PrismaService();
const second = new PrismaService();
const audit = new AuditRepo(first);
const otherAudit = new AuditRepo(second);
const repo = new PrismaCredentialRepo(first, audit);
const otherRepo = new PrismaCredentialRepo(second, otherAudit);
const service = new CredentialService(repo, TEST_CONFIG);
const otherService = new CredentialService(otherRepo, TEST_CONFIG);
const principal = () => ({
  projectId: `test_${randomUUID()}`,
  clientId: 'test-client',
  scopes: ['tokens:manage', 'logs:read'],
});
const dto = () =>
  Object.assign(new CreateCredentialDto(), { kind: 'mcp', name: 'reader', scopes: ['logs:read'] });
afterAll(async () => {
  await first.onModuleDestroy();
  await second.onModuleDestroy();
});

describe('PostgreSQL credential and audit persistence', () => {
  test('survives a new connection and revocation applies across service instances', async () => {
    const owner = principal();
    const issued = await service.issue(dto(), owner);
    expect(await otherService.verify(issued.value)).toMatchObject({ clientId: owner.clientId });
    const rows = await otherService.list(owner);
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty('hash');
    expect(rows[0]).not.toHaveProperty('value');
    await otherService.revoke(issued.id, owner);
    await expect(service.verify(issued.value)).rejects.toThrow();
    expect((await audit.list(owner.projectId)).map((entry) => entry.type)).toEqual([
      'credential.created',
      'credential.revoked',
    ]);
    expect(await audit.verifyChain(owner.projectId)).toEqual({ ok: true, length: 2 });
  });

  test('the ten-credential cap holds across concurrent instances', async () => {
    const owner = principal();
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        (index % 2 ? otherService : service).issue(dto(), owner),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(10);
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(10);
    for (const result of rejected)
      if (result.status === 'rejected') expect(result.reason.status).toBe(409);
    expect(
      await first.orm.public.Credential.where({ projectId: owner.projectId })
        .aggregate((a) => ({ total: a.count() }))
        .then((r) => r.total),
    ).toBe(10);
    expect(await audit.verifyChain(owner.projectId)).toEqual({ ok: true, length: 10 });
  });

  test('audit failure rolls back a credential write', async () => {
    class FailingAudit extends AuditRepo {
      override async appendInTx(
        _tx: AuditTransaction,
        _projectId: string,
        _input: AuditDraft,
      ): Promise<never> {
        throw new Error('test audit write failed');
      }
    }
    const owner = principal();
    const failing = new CredentialService(
      new PrismaCredentialRepo(first, new FailingAudit(first)),
      TEST_CONFIG,
    );
    await expect(failing.issue(dto(), owner)).rejects.toThrow('test audit write failed');
    expect(
      await first.orm.public.Credential.where({ projectId: owner.projectId })
        .aggregate((a) => ({ total: a.count() }))
        .then((r) => r.total),
    ).toBe(0);
  });

  test('records expiry once, including when two instances observe it', async () => {
    const owner = principal();
    const issued = await service.issue(dto(), owner);
    await first.orm.public.Credential.where({ id: issued.id }).updateFirst({
      expiresAt: new Date('2020-01-01T00:00:00.000Z'),
    });
    const attempts = await Promise.allSettled([
      service.verify(issued.value),
      otherService.verify(issued.value),
    ]);
    expect(attempts.every((attempt) => attempt.status === 'rejected')).toBe(true);
    const entries = await audit.list(owner.projectId);
    expect(entries.map((entry) => entry.type)).toEqual([
      'credential.created',
      'credential.expired',
    ]);
    expect(JSON.stringify(entries)).not.toContain(issued.value);
  });

  test('a direct UPDATE on audit_entries fails and leaves the chain intact', async () => {
    const owner = principal();
    await service.issue(dto(), owner);
    await expect(
      first.client.execute(
        first.client.raw
          .sql`UPDATE audit_entries SET actor = 'changed' WHERE project_id = ${owner.projectId}`
          .affectedCount()
          .build(),
      ),
    ).rejects.toThrow('append-only');
    expect(await audit.verifyChain(owner.projectId)).toEqual({ ok: true, length: 1 });
  });

  test('a direct DELETE on audit_entries fails and leaves the chain intact', async () => {
    const owner = principal();
    await service.issue(dto(), owner);
    await expect(
      first.client.execute(
        first.client.raw.sql`DELETE FROM audit_entries WHERE project_id = ${owner.projectId}`
          .affectedCount()
          .build(),
      ),
    ).rejects.toThrow('append-only');
    expect(await audit.verifyChain(owner.projectId)).toEqual({ ok: true, length: 1 });
  });

  test('an audit entry survives an API restart', async () => {
    const owner = principal();
    const appended = await audit.append(owner.projectId, {
      key: 'restart:probe',
      actor: owner.clientId,
      type: 'restart.probe',
      payload: { note: 'before restart' },
    });
    // A restart drops every connection and builds a new client, as a new API process does.
    // This proves the data is in PostgreSQL and not in client memory.
    // It does not start a new process.
    const restarted = new PrismaService();
    try {
      const reborn = new AuditRepo(restarted);
      expect(await reborn.list(owner.projectId)).toEqual([appended]);
      expect(await reborn.verifyChain(owner.projectId)).toEqual({ ok: true, length: 1 });
      const next = await reborn.append(owner.projectId, {
        key: 'restart:after',
        actor: owner.clientId,
        type: 'restart.after',
        payload: {},
      });
      expect(next).toMatchObject({ seq: 2, prevHash: appended.hash });
      expect(await reborn.verifyChain(owner.projectId)).toEqual({ ok: true, length: 2 });
    } finally {
      await restarted.onModuleDestroy();
    }
  });

  test('concurrent audit appends retain sequence and canonical JSON after persistence', async () => {
    const owner = principal();
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        (index % 2 ? audit : otherAudit).append(owner.projectId, {
          key: `concurrent:${index}`,
          actor: owner.clientId,
          type: 'test',
          payload: JSON.parse('{"__proto__":{"safe":true},"value":1}'),
        }),
      ),
    );
    expect(await audit.verifyChain(owner.projectId)).toEqual({ ok: true, length: 8 });
    expect(
      (await audit.list(owner.projectId, { afterSeq: 2, limit: 2 })).map((entry) => entry.seq),
    ).toEqual([3, 4]);
  });
});
