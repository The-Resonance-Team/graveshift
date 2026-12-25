import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import { verifyEntries } from '@graveshift/core';

import { AuditRepo } from '../../src/audit/audit.repo';
import type { PostgresClient, PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../../src/prisma/contract.d.js';
import type { PrismaService } from '../../src/infra/prisma.service';
import { dbTestEnabled, openTestDatabase, resetDatabase } from './fixtures';

const draft = { key: 'producer:1', actor: 'fixture', type: 'test.event', payload: { n: 1 } };
let db: PrismaService;
let audit: AuditRepo;

function rawExec(
  q: PostgresClient<Contract> | PostgresTransactionContext<Contract>,
  sql: string,
): Promise<unknown> {
  return q.execute(
    q.raw
      .sql([sql] as unknown as TemplateStringsArray)
      .affectedCount()
      .build(),
  );
}

describe.skipIf(!dbTestEnabled)('Postgres audit integrity', () => {
  beforeAll(async () => {
    db = await openTestDatabase();
    audit = new AuditRepo(db);
  });
  beforeEach(async () => resetDatabase(db));
  afterAll(async () => db.onModuleDestroy());

  test('raw UPDATE and DELETE are rejected by the migrated Postgres triggers', async () => {
    await audit.append('project-1', draft);
    await expect(rawExec(db.client, `UPDATE audit_entries SET actor = 'forged'`)).rejects.toThrow(
      'append-only',
    );
    await expect(rawExec(db.client, 'DELETE FROM audit_entries')).rejects.toThrow('append-only');
    expect(await audit.verifyChain('project-1')).toEqual({ ok: true, length: 1 });
  });

  test.each([
    { actor: 'forged' },
    { eventType: 'forged' },
    { payload: { n: 99 } },
    { at: new Date('2000-01-01T00:00:00.000Z') },
    { incidentId: 'forged' },
    { hash: 'f'.repeat(64) },
  ])('verification detects bypassed field tampering: %j', async (data) => {
    await audit.append('project-1', draft);
    await audit.append('project-1', { ...draft, key: 'producer:2' });
    await db.transaction(async (tx) => {
      await rawExec(tx, 'SET LOCAL session_replication_role = replica');
      await tx.orm.public.AuditEntry.where({ projectId: 'project-1', seq: 1 }).updateFirst(
        data as never,
      );
    });
    expect(await audit.verifyChain('project-1')).toEqual({
      ok: false,
      brokenAtSeq: 1,
      reason: 'hash mismatch',
    });
  });

  test('verification detects a bypassed previous-hash edit', async () => {
    await audit.append('project-1', draft);
    await db.transaction(async (tx) => {
      await rawExec(tx, 'SET LOCAL session_replication_role = replica');
      await tx.orm.public.AuditEntry.where({ projectId: 'project-1', seq: 1 }).updateFirst({
        prevHash: 'f'.repeat(64),
      });
    });
    expect(await audit.verifyChain('project-1')).toEqual({
      ok: false,
      brokenAtSeq: 1,
      reason: 'prevHash mismatch',
    });
  });

  test('verification detects a bypassed sequence edit', async () => {
    await audit.append('project-1', draft);
    await db.transaction(async (tx) => {
      await rawExec(tx, 'SET LOCAL session_replication_role = replica');
      await tx.orm.public.AuditEntry.where({ projectId: 'project-1', seq: 1 }).updateFirst({
        seq: 2,
      });
    });
    expect(await audit.verifyChain('project-1')).toEqual({
      ok: false,
      brokenAtSeq: 1,
      reason: 'sequence gap or reorder',
    });
  });

  test('verification detects removal of an interior row', async () => {
    await [1, 2, 3].reduce(
      (prior, n) =>
        prior
          .then(() => audit.append('project-1', { ...draft, key: `entry:${n}` }))
          .then(() => undefined),
      Promise.resolve(),
    );
    await db.transaction(async (tx) => {
      await rawExec(tx, 'SET LOCAL session_replication_role = replica');
      await tx.orm.public.AuditEntry.where({ projectId: 'project-1', seq: 2 }).deleteFirst();
    });
    expect(await audit.verifyChain('project-1')).toEqual({
      ok: false,
      brokenAtSeq: 2,
      reason: 'sequence gap or reorder',
    });
  });

  test('a __proto__ payload survives JSONB and duplicate delivery with a valid hash', async () => {
    const input = {
      ...draft,
      payload: JSON.parse(
        '{"__proto__":{"polluted":true},"nested":{"__proto__":{"n":1},"z":3},"n":2}',
      ),
    };
    const original = await audit.append('project-1', input);
    expect(await audit.append('project-1', input)).toEqual(original);
    const rows = await audit.list('project-1');
    expect(rows).toEqual([original]);
    expect(verifyEntries(rows)).toEqual({ ok: true, length: 1 });
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
  });
});
