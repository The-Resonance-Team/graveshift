import { PrRefSchema } from '@graveshift/core';
import { redact } from '@graveshift/redactor';
import {
  FixResultSchema,
  RecordedPublicationSchema,
  WorkError,
  WORK_LEASE_MS,
  type Abandon,
  type AbortPublication,
  type FixResult,
  type Heartbeat,
  type HeartbeatResult,
  type WorkCaller,
} from '@graveshift/work';
import { and } from '@prisma/orm-postgres/orm-client';
import { addMilliseconds } from 'date-fns';

import type { AuditSink } from '../audit/audit.sink';
import { databaseNow } from '../prisma/raw';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';
import { assertWorker } from './work-item.lease';
import { workAudit } from './work-item.mapper';
import { recordResult, requireCommand } from './work-item.receipts';
import {
  activeAttempt,
  commandReceipt,
  fenceAttempt,
  fenceWork,
  loadWork,
} from './work-item.state';

export async function heartbeat(
  tx: PostgresTransactionContext<Contract>,
  caller: WorkCaller,
  id: string,
  input: Heartbeat,
): Promise<HeartbeatResult> {
  if (caller.workerId !== undefined && caller.workerId !== input.workerId)
    return { renewed: false };
  const receipt = await commandReceipt(tx, caller, id);
  if (receipt?.attemptId !== input.attemptId) return { renewed: false };
  const snapshot = await loadWork(tx, { projectId: caller.projectId, id });
  const attempt = snapshot.activeAttempt;
  if (attempt?.id !== input.attemptId || attempt.workerId !== input.workerId)
    return { renewed: false };
  const now = await databaseNow(tx);
  const changed = await tx.orm.public.FixAttempt.where({
    projectId: caller.projectId,
    id: input.attemptId,
    workItemId: id,
    workerId: input.workerId,
  })
    .where((m) => m.state.in(['claimed', 'running', 'publishing']))
    .where((m) => m.leaseUntil.gt(now))
    .where((m) =>
      m.workItem.some({
        projectId: caller.projectId,
        id,
        activeAttemptId: input.attemptId,
      }),
    )
    .updateAndCount({
      leaseUntil: addMilliseconds(now, WORK_LEASE_MS),
      updatedAt: new Date(attempt.updatedAt),
    });
  return { renewed: changed === 1 };
}

export async function abandon(
  tx: PostgresTransactionContext<Contract>,
  audit: AuditSink,
  caller: WorkCaller,
  id: string,
  input: Abandon,
): Promise<FixResult> {
  const snapshot = await loadWork(tx, { projectId: caller.projectId, id });
  const attempt = activeAttempt(snapshot, input, ['claimed', 'running']);
  await requireCommand(tx, caller, id, attempt);
  const now = await databaseNow(tx);
  if (attempt.leaseUntil === null || new Date(attempt.leaseUntil) > now) {
    throw new WorkError('LEASE_ACTIVE', 'The Fix attempt still has an execution lease');
  }
  if (attempt.publication !== null) {
    throw new WorkError('INVALID_OUTCOME', 'A publication must be reconciled');
  }
  const result = FixResultSchema.parse({
    item: snapshot.item,
    trigger: attempt.trigger,
    attemptId: attempt.id,
    ok: false,
    effect: 'deny',
    pr: null,
    reason: 'Execution interrupted before publication',
    failure: 'fix_error',
    routing: null,
  });
  await fenceWork(tx, caller, id, snapshot, { activeAttemptId: null });
  await fenceAttempt(
    tx,
    caller,
    attempt,
    { state: 'failed', result: result as never, leaseUntil: null },
    (m) => and(m.leaseUntil.lte(now), m.publication.isNull()),
  );
  await recordResult(tx, caller, id, result);
  await audit.appendInTx(
    tx,
    caller.projectId,
    workAudit(caller, id, 'abandoned', {
      version: snapshot.version + 1,
      attemptId: attempt.id,
      state: 'failed',
    }),
  );
  return result;
}

export async function abortPublication(
  tx: PostgresTransactionContext<Contract>,
  audit: AuditSink,
  caller: WorkCaller,
  id: string,
  input: AbortPublication,
): Promise<FixResult> {
  const snapshot = await loadWork(tx, { projectId: caller.projectId, id });
  const attempt = activeAttempt(snapshot, input, ['publishing']);
  await requireCommand(tx, caller, id, attempt);
  assertWorker(attempt, caller);
  const outcome = input.outcome;
  if (
    attempt.publication === null ||
    PrRefSchema.safeParse(attempt.publication).success ||
    RecordedPublicationSchema.safeParse(attempt.publication).success ||
    outcome.ok ||
    outcome.pr !== null ||
    ['publication_uncertain', 'awaiting_answer', 'needs_human'].includes(outcome.failure) ||
    (outcome.routing !== null && outcome.routing.kind !== 'routed')
  ) {
    throw new WorkError(
      'INVALID_OUTCOME',
      'Only a known failure before publication can release its intent',
    );
  }
  const result = FixResultSchema.parse({
    ...outcome,
    item: snapshot.item,
    trigger: attempt.trigger,
    attemptId: attempt.id,
    reason: outcome.reason === null ? null : redact(outcome.reason),
  });
  await fenceWork(tx, caller, id, snapshot, { activeAttemptId: null });
  await fenceAttempt(tx, caller, attempt, {
    state: 'failed',
    publication: null,
    baseSha: null,
    result: result as never,
    leaseUntil: null,
  });
  await recordResult(tx, caller, id, result);
  await audit.appendInTx(
    tx,
    caller.projectId,
    workAudit(caller, id, 'publication_aborted', {
      version: snapshot.version + 1,
      attemptId: attempt.id,
      state: 'failed',
    }),
  );
  return result;
}
