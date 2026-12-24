import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import { AuditRepo } from '../../src/audit/audit.repo';
import { inAuditTransaction } from '../../src/audit/audit.transaction';
import type { PrismaService } from '../../src/infra/prisma.service';
import { databaseNow } from '../../src/prisma/raw';
import { dbTestEnabled, modelCounts, openTestDatabase, resetDatabase } from './fixtures';

let db: PrismaService;

async function claimData() {
  const expiresAt = await databaseNow(db.client);
  expiresAt.setMinutes(expiresAt.getMinutes() + 15);
  return {
    projectId: 'project-1',
    tokenId: 'token-1',
    actionId: 'action-1',
    requestHash: 'fixture-request-hash',
    service: 'fixture',
    incidentId: 'haunting-1',
    state: 'admitted',
    expiresAt,
  };
}

describe.skipIf(!dbTestEnabled)('Postgres durable ActionClaim foundation', () => {
  beforeAll(async () => {
    db = await openTestDatabase();
  });
  beforeEach(async () => resetDatabase(db));
  afterAll(async () => db.onModuleDestroy());

  test('admission and completion survive client restarts', async () => {
    const original = await db.orm.public.ActionClaim.create(await claimData());
    expect(String(original.state)).toBe('admitted');
    expect(original.admittedAt).toBeInstanceOf(Date);
    expect(original.expiresAt.getTime()).toBeGreaterThan(original.admittedAt.getTime());
    expect(original.completedAt).toBeNull();
    expect(original.result).toBeNull();
    await db.onModuleDestroy();
    db = await openTestDatabase();
    const where = { projectId: original.projectId, tokenId: original.tokenId };
    expect(await db.orm.public.ActionClaim.where(where).first()).toEqual(original);
    const completed = await db.orm.public.ActionClaim.where(where).updateFirst({
      state: 'completed',
      completedAt: original.admittedAt,
      result: { status: 'executed' } as never,
    });
    if (completed === null) throw new Error();
    await db.onModuleDestroy();
    db = await openTestDatabase();
    const restored = await db.orm.public.ActionClaim.where(where).firstOrThrow();
    expect(restored).toEqual(completed);
    expect(String(restored.state)).toBe('completed');
  });

  test('concurrent admission of one token produces exactly one durable claim', async () => {
    const data = await claimData();
    const results = await Promise.allSettled([
      db.orm.public.ActionClaim.create(data),
      db.orm.public.ActionClaim.create({ ...data, actionId: 'action-2' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(
      rejected?.status === 'rejected'
        ? typeof rejected.reason === 'object' &&
            rejected.reason !== null &&
            'sqlState' in rejected.reason &&
            rejected.reason.sqlState === '23505'
        : false,
    ).toBe(true);
    expect(await db.orm.public.ActionClaim.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 1,
    });
  });

  test('a new token cannot readmit the same action in one project', async () => {
    const data = await claimData();
    await db.orm.public.ActionClaim.create(data);
    await expect(
      db.orm.public.ActionClaim.create({ ...data, tokenId: 'token-2' }),
    ).rejects.toHaveProperty('sqlState', '23505');
    expect(
      await db.orm.public.ActionClaim.where({
        projectId: data.projectId,
        actionId: data.actionId,
      }).first(),
    ).toMatchObject({ tokenId: data.tokenId });
  });

  test('token and action uniqueness are project-scoped', async () => {
    const data = await claimData();
    await db.orm.public.ActionClaim.create(data);
    await db.orm.public.ActionClaim.create({ ...data, projectId: 'project-2', service: 'other' });
    const rows = await db.orm.public.ActionClaim.where({
      projectId: 'project-1',
      service: 'fixture',
    }).all();
    expect(rows).toHaveLength(1);
    expect(String(rows[0]?.projectId)).toBe('project-1');
    expect(await db.orm.public.ActionClaim.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 2,
    });
  });

  test('the claim and its admission audit entry commit together', async () => {
    const data = await claimData();
    const audit = new AuditRepo(db);
    await inAuditTransaction(db, async (tx) => {
      await tx.orm.public.ActionClaim.create(data);
      await audit.appendInTx(tx, data.projectId, {
        key: `actuator:${data.tokenId}:admission`,
        actor: 'actuator',
        type: 'actuator.admitted',
        incidentId: data.incidentId,
        payload: { actionId: data.actionId, service: data.service },
      });
    });
    expect(await modelCounts(db)).toMatchObject({ actionClaim: 1, auditEntry: 1 });
    expect(await audit.verifyChain(data.projectId)).toEqual({ ok: true, length: 1 });
  });

  test('a failed audit rolls back a staged claim before any privileged effect', async () => {
    const data = await claimData();
    const audit = new AuditRepo(db);
    const draft = { key: 'admission-1', actor: 'actuator', type: 'actuator.admitted', payload: {} };
    await audit.append(data.projectId, draft);
    await expect(
      inAuditTransaction(db, async (tx) => {
        await tx.orm.public.ActionClaim.create(data);
        await audit.appendInTx(tx, data.projectId, { ...draft, payload: { different: true } });
      }),
    ).rejects.toHaveProperty('code', 'AUDIT_KEY_CONFLICT');
    expect(await modelCounts(db)).toMatchObject({ actionClaim: 0, auditEntry: 1 });
  });

  test('the owned model registry resets and counts ActionClaim', async () => {
    await db.orm.public.ActionClaim.create(await claimData());
    expect(await modelCounts(db)).toMatchObject({ actionClaim: 1 });
    await resetDatabase(db);
    const first = await modelCounts(db);
    expect(first.actionClaim).toBe(0);
    expect(Object.values(first).every((count) => count === 0)).toBe(true);
    await resetDatabase(db);
    expect(await modelCounts(db)).toEqual(first);
  });
});
