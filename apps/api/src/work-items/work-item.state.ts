import {
  WorkError,
  WorkOutcomeSchema,
  type CanonicalWorkRef,
  type FixAttempt,
  type WorkCaller,
  type WorkOutcome,
  type WorkRequest,
  type WorkSnapshot,
} from '@graveshift/work';
import type {
  ModelAccessor,
  ScalarUpdateValues,
  WhereCallbackResult,
} from '@prisma/orm-postgres/orm-client';

import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';
import { requestHash, toSnapshot } from './work-item.mapper';
import {
  FIX_ATTEMPT_SELECT,
  WORK_COMMAND_SELECT,
  WORK_ITEM_SELECT,
  type CommandRow,
} from './work-item.select';

export type WorkItemPatch = Omit<ScalarUpdateValues<Contract, 'WorkItem', 'public'>, 'version'>;
export type FixAttemptPatch = Omit<ScalarUpdateValues<Contract, 'FixAttempt', 'public'>, 'version'>;
export type AttemptCondition = (
  m: ModelAccessor<Contract, 'FixAttempt', 'public'>,
) => WhereCallbackResult<Contract>;

export async function loadWork(
  tx: PostgresTransactionContext<Contract>,
  ref: CanonicalWorkRef,
): Promise<WorkSnapshot> {
  const row = await tx.orm.public.WorkItem.where(ref)
    .select(...WORK_ITEM_SELECT)
    .first();
  if (row === null) throw new WorkError('WORK_NOT_FOUND', 'This Work item does not exist');
  const attempt =
    row.activeAttemptId === null
      ? null
      : await tx.orm.public.FixAttempt.where({
          id: row.activeAttemptId,
          projectId: ref.projectId,
          workItemId: ref.id,
        })
          .select(...FIX_ATTEMPT_SELECT)
          .first();
  return toSnapshot(row, attempt ?? undefined);
}

export async function commandReceipt(
  tx: PostgresTransactionContext<Contract>,
  caller: WorkCaller,
  id: string,
  request?: WorkRequest,
): Promise<CommandRow | null> {
  const row = await tx.orm.public.WorkCommand.where({
    projectId: caller.projectId,
    commandId: caller.commandId,
  })
    .select(...WORK_COMMAND_SELECT)
    .first();
  if (
    row &&
    (row.workItemId !== id ||
      row.actor !== caller.actor ||
      (request !== undefined && row.requestHash !== requestHash(caller, id, request)))
  ) {
    throw new WorkError('COMMAND_CONFLICT', 'This command ID was used for different content');
  }
  return row;
}

export function recordedOutcome(row: CommandRow): WorkOutcome | null {
  return row.result === null ? null : WorkOutcomeSchema.parse(row.result);
}

export async function createReceipt(
  tx: PostgresTransactionContext<Contract>,
  caller: WorkCaller,
  id: string,
  request: WorkRequest,
  workVersion: number,
  attemptId?: string,
): Promise<void> {
  await tx.orm.public.WorkCommand.create({
    projectId: caller.projectId,
    commandId: caller.commandId,
    workItemId: id,
    actor: caller.actor,
    kind: request.kind,
    requestHash: requestHash(caller, id, request),
    workVersion,
    ...(attemptId === undefined ? {} : { attemptId }),
  });
}

export function assertVersion(snapshot: WorkSnapshot, expected: number): void {
  if (snapshot.version !== expected) changedState();
}

export function changedState(): never {
  throw new WorkError('STATE_CHANGED', 'The Work item changed. Read its current state');
}

export function assertSavedVersion(snapshot: WorkSnapshot, receipt: CommandRow): void {
  if (receipt.workVersion === null) changedState();
  assertVersion(snapshot, receipt.workVersion);
}

export function activeAttempt(
  snapshot: WorkSnapshot,
  input: { attemptId: string; attemptVersion: number; expectedVersion: number },
  states: readonly FixAttempt['state'][],
): FixAttempt {
  assertVersion(snapshot, input.expectedVersion);
  const attempt = snapshot.activeAttempt;
  if (
    attempt === undefined ||
    attempt.id !== input.attemptId ||
    attempt.version !== input.attemptVersion ||
    !states.includes(attempt.state)
  )
    changedState();
  return attempt;
}

export async function fenceWork(
  tx: PostgresTransactionContext<Contract>,
  caller: WorkCaller,
  id: string,
  snapshot: WorkSnapshot,
  data: WorkItemPatch,
): Promise<void> {
  const changed = await tx.orm.public.WorkItem.where({
    projectId: caller.projectId,
    id,
    version: snapshot.version,
    status: snapshot.item.status,
    activeAttemptId: snapshot.activeAttempt?.id ?? null,
  }).updateAndCount((m, { fns }) => ({
    ...data,
    version: fns.raw`${m.version} + 1`.returns('pg/int4@1'),
  }));
  if (changed !== 1) changedState();
}

export async function fenceAttempt(
  tx: PostgresTransactionContext<Contract>,
  caller: WorkCaller,
  attempt: FixAttempt,
  data: FixAttemptPatch,
  condition?: AttemptCondition,
): Promise<void> {
  const collection = tx.orm.public.FixAttempt.where({
    projectId: caller.projectId,
    id: attempt.id,
    workItemId: attempt.workItemId,
    version: attempt.version,
    state: attempt.state,
    workerId: attempt.workerId,
  });
  const changed = await (
    condition === undefined ? collection : collection.where(condition)
  ).updateAndCount((m, { fns }) => ({
    ...data,
    version: fns.raw`${m.version} + 1`.returns('pg/int4@1'),
  }));
  if (changed !== 1) changedState();
}
