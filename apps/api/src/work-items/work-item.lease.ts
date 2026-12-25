import { WORK_LEASE_MS, WorkError, type FixAttempt, type WorkCaller } from '@graveshift/work';
import { addMilliseconds } from 'date-fns';

import { databaseNow } from '../prisma/raw';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';

export async function newLease(tx: PostgresTransactionContext<Contract>, caller: WorkCaller) {
  return {
    workerId: caller.workerId ?? null,
    leaseUntil: addMilliseconds(await databaseNow(tx), WORK_LEASE_MS),
  };
}

export function assertWorker(attempt: FixAttempt, caller: WorkCaller): void {
  if (attempt.workerId !== null && attempt.workerId !== caller.workerId) {
    throw new WorkError('WORKER_CHANGED', 'Another worker owns this Fix attempt');
  }
}

export async function requireLiveLease(
  tx: PostgresTransactionContext<Contract>,
  attempt: FixAttempt,
  caller: WorkCaller,
): Promise<Date> {
  assertWorker(attempt, caller);
  const now = await databaseNow(tx);
  if (attempt.leaseUntil === null || new Date(attempt.leaseUntil) <= now) {
    throw new WorkError('LEASE_EXPIRED', 'The Fix attempt execution lease expired');
  }
  return now;
}

/** Recording a confirmed remote effect can transfer an expired publication to its recovery worker. */
export async function publicationOwner(
  tx: PostgresTransactionContext<Contract>,
  attempt: FixAttempt,
  caller: WorkCaller,
) {
  if (attempt.workerId === null || attempt.workerId === caller.workerId) return {};
  const now = await databaseNow(tx);
  if (
    caller.workerId === undefined ||
    (attempt.leaseUntil !== null && new Date(attempt.leaseUntil) > now)
  ) {
    throw new WorkError('WORKER_CHANGED', 'Another worker owns this Fix attempt');
  }
  return newLease(tx, caller);
}
