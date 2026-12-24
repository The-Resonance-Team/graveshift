import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import { AuditRepo } from '../../src/audit/audit.repo';
import { inAuditTransaction } from '../../src/audit/audit.transaction';
import type { PrismaService } from '../../src/infra/prisma.service';
import { requireRow } from '../../src/prisma/errors';
import {
  FIXTURE_AT,
  dbTestEnabled,
  openTestDatabase,
  resetDatabase,
  workItemData,
} from './fixtures';

let db: PrismaService;

describe.skipIf(!dbTestEnabled)('Postgres FixAttempt schema foundation', () => {
  beforeAll(async () => {
    db = await openTestDatabase();
  });
  beforeEach(async () => {
    await resetDatabase(db);
    await db.orm.public.WorkItem.create(workItemData());
  });
  afterAll(async () => db.onModuleDestroy());

  test('persists private progress, params, question, result, publication, and versions', async () => {
    const created = await db.orm.public.FixAttempt.create({
      id: 'attempt-1',
      projectId: 'project-1',
      commandId: 'command-1',
      workItemId: 'work-1',
      agent: 'fixture',
      trigger: 'fix_now',
      state: 'awaiting_answer',
      routingProgress: { next: 'question-1' } as never,
      params: { service: 'fixture' } as never,
      questionId: 'question-1',
      result: { known: true } as never,
      publication: { branch: 'fixture' } as never,
      baseSha: 'fixture-base',
      createdAt: new Date(FIXTURE_AT),
    });
    expect(created.version).toBe(0);
    expect(created.createdAt.toISOString()).toBe('2026-11-21T00:00:00.000Z');
    const updated = requireRow(
      await db.orm.public.FixAttempt.where({ id: 'attempt-1' }).updateFirst((m, { fns }) => ({
        state: 'uncertain',
        version: fns.raw`${m.version} + 1`.returns('pg/int4@1'),
      })),
    );
    const fresh = await openTestDatabase();
    try {
      expect(await fresh.orm.public.FixAttempt.where({ id: 'attempt-1' }).first()).toEqual(updated);
      expect(updated.version).toBe(1);
      expect(updated.routingProgress).toEqual({ next: 'question-1' });
      expect(String(updated.questionId)).toBe('question-1');
    } finally {
      await fresh.onModuleDestroy();
    }
  });

  test('the Work item relation refuses a FixAttempt in another project', async () => {
    await expect(
      db.orm.public.FixAttempt.create({
        id: 'foreign-attempt',
        projectId: 'project-2',
        commandId: 'command-1',
        workItemId: 'work-1',
        agent: 'fixture',
        trigger: 'auto_fix',
        state: 'claimed',
        params: {} as never,
      }),
    ).rejects.toHaveProperty('sqlState', '23503');
    expect(await db.orm.public.FixAttempt.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 0,
    });
  });

  test('a version predicate admits one active claim and its audit row under contention', async () => {
    const audit = new AuditRepo(db);
    const claim = (id: string) =>
      inAuditTransaction(db, async (tx) => {
        const changed = await tx.orm.public.WorkItem.where({
          projectId: 'project-1',
          id: 'work-1',
          version: 0,
          activeAttemptId: null,
        }).updateAndCount((m, { fns }) => ({
          activeAttemptId: id,
          version: fns.raw`${m.version} + 1`.returns('pg/int4@1'),
        }));
        if (changed === 0) return false;
        await tx.orm.public.FixAttempt.create({
          id,
          projectId: 'project-1',
          commandId: `command:${id}`,
          workItemId: 'work-1',
          agent: 'fixture',
          trigger: 'fix_now',
          state: 'claimed',
          params: {} as never,
        });
        await audit.appendInTx(tx, 'project-1', {
          key: `claim:${id}`,
          actor: 'fixture',
          type: 'fix.claimed',
          payload: { attemptId: id },
        });
        return true;
      });
    const results = await Promise.all([claim('attempt-1'), claim('attempt-2')]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await db.orm.public.FixAttempt.aggregate((a) => ({ total: a.count() }))).toEqual({
      total: 1,
    });
    const work = await db.orm.public.WorkItem.where({ id: 'work-1' }).firstOrThrow();
    expect(work.version).toBe(1);
    const attempt = await db.orm.public.FixAttempt.where({
      id: work.activeAttemptId!,
    }).firstOrThrow();
    expect(attempt.workItemId).toBe(work.id);
    const entries = await audit.list('project-1');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.payload.attemptId).toBe(attempt.id);
    expect(await audit.verifyChain('project-1')).toEqual({ ok: true, length: 1 });
  });

  test('one command can create at most one attempt in its project under contention', async () => {
    const create = (id: string) =>
      db.orm.public.FixAttempt.create({
        id,
        projectId: 'project-1',
        commandId: 'same-command',
        workItemId: 'work-1',
        agent: 'fixture',
        trigger: 'fix_now',
        state: 'claimed',
        params: {} as never,
      });
    const results = await Promise.allSettled([create('attempt-1'), create('attempt-2')]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(
      await db.orm.public.FixAttempt.where({
        projectId: 'project-1',
        commandId: 'same-command',
      }).aggregate((a) => ({ total: a.count() })),
    ).toEqual({ total: 1 });
    const stored = await db.orm.public.FixAttempt.where({
      projectId: 'project-1',
      commandId: 'same-command',
    }).firstOrThrow();
    expect(String(stored.commandId)).toBe('same-command');
  });
});
