import { NEEDS_HUMAN, PrRefSchema } from '@graveshift/core';
import { redact } from '@graveshift/redactor';
import {
  FixCompletionSchema,
  FixResultSchema,
  PublicationIntentSchema,
  RecordedPublicationSchema,
  WorkError,
  type BeginPublication,
  type FinishAttempt,
  type FixResult,
  type RecordPublication,
  type WorkCaller,
  type WorkSnapshot,
} from '@graveshift/work';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';

import type { AuditSink } from '../audit/audit.sink';
import { assertWorker, publicationOwner, requireLiveLease } from './work-item.lease';
import { workAudit } from './work-item.mapper';
import { recordResult, requireCommand } from './work-item.receipts';
import { activeAttempt, fenceAttempt, fenceWork, loadWork } from './work-item.state';

export async function beginPublication(
  tx: PostgresTransactionContext<Contract>,
  audit: AuditSink,
  caller: WorkCaller,
  id: string,
  input: BeginPublication,
): Promise<WorkSnapshot> {
  const snapshot = await loadWork(tx, { projectId: caller.projectId, id });
  const attempt = activeAttempt(snapshot, input, ['claimed', 'running']);
  await requireCommand(tx, caller, id, attempt);
  const now = await requireLiveLease(tx, attempt, caller);
  if (attempt.publication !== null) {
    throw new WorkError('INVALID_OUTCOME', 'Publication must be reconciled before another write');
  }
  await fenceWork(tx, caller, id, snapshot, {});
  await fenceAttempt(
    tx,
    caller,
    attempt,
    {
      state: 'publishing',
      publication: input.intent as never,
      baseSha: input.intent.baseSha,
    },
    (m) => m.leaseUntil.gt(now),
  );
  await audit.appendInTx(
    tx,
    caller.projectId,
    workAudit(caller, id, 'publication_started', {
      version: snapshot.version + 1,
      attemptId: attempt.id,
      state: 'publishing',
    }),
  );
  return loadWork(tx, { projectId: caller.projectId, id });
}

export async function recordPublication(
  tx: PostgresTransactionContext<Contract>,
  caller: WorkCaller,
  id: string,
  input: RecordPublication,
): Promise<WorkSnapshot> {
  const snapshot = await loadWork(tx, { projectId: caller.projectId, id });
  const attempt = activeAttempt(snapshot, input, ['publishing', 'uncertain']);
  await requireCommand(tx, caller, id, attempt);
  const ownership = await publicationOwner(tx, attempt, caller);
  const recorded = RecordedPublicationSchema.safeParse(attempt.publication);
  const intent = PublicationIntentSchema.safeParse(
    recorded.success ? recorded.data.intent : attempt.publication,
  );
  const known = PrRefSchema.safeParse(recorded.success ? recorded.data.pr : attempt.publication);
  const target = intent.success ? intent.data : known.success ? known.data : null;
  if (
    target === null ||
    target.repo !== input.pr.repo ||
    target.branch !== input.pr.branch ||
    attempt.baseSha !== input.baseSha
  ) {
    throw new WorkError('INVALID_OUTCOME', 'The Exorcism must match the saved publication intent');
  }
  if (known.success && JSON.stringify(known.data) !== JSON.stringify(input.pr)) {
    throw new WorkError('INVALID_OUTCOME', 'A known Exorcism cannot be replaced');
  }
  await fenceWork(tx, caller, id, snapshot, {
    draftPr: input.pr as never,
  });
  await fenceAttempt(tx, caller, attempt, {
    state: 'publishing',
    publication: (recorded.success
      ? recorded.data
      : intent.success
        ? { intent: intent.data, pr: input.pr }
        : input.pr) as never,
    ...ownership,
  });
  return loadWork(tx, { projectId: caller.projectId, id });
}

export async function finishAttempt(
  tx: PostgresTransactionContext<Contract>,
  audit: AuditSink,
  caller: WorkCaller,
  id: string,
  input: FinishAttempt,
): Promise<FixResult> {
  const snapshot = await loadWork(tx, { projectId: caller.projectId, id });
  const attempt = activeAttempt(snapshot, input, ['claimed', 'running', 'publishing', 'uncertain']);
  await requireCommand(tx, caller, id, attempt);
  assertWorker(attempt, caller);
  const running = attempt.state === 'claimed' || attempt.state === 'running';
  const now = running ? await requireLiveLease(tx, attempt, caller) : undefined;
  const outcome = FixCompletionSchema.parse(input.outcome);
  const recorded = RecordedPublicationSchema.safeParse(attempt.publication);
  const known = PrRefSchema.safeParse(recorded.success ? recorded.data.pr : attempt.publication);
  if (
    (input.state === 'completed') !== outcome.ok ||
    (input.state === 'needs_human' && outcome.failure !== 'needs_human') ||
    (input.state === 'uncertain' && outcome.failure !== 'publication_uncertain')
  ) {
    throw new WorkError('INVALID_OUTCOME', 'The attempt state and outcome must agree');
  }
  if (
    outcome.pr !== null &&
    (!known.success || JSON.stringify(outcome.pr) !== JSON.stringify(known.data))
  ) {
    throw new WorkError('INVALID_OUTCOME', 'Record the known Exorcism before completion');
  }
  if (attempt.publication !== null && !known.success && input.state !== 'uncertain') {
    throw new WorkError('INVALID_OUTCOME', 'Reconcile the uncertain publication before completion');
  }
  if (input.state === 'uncertain' && attempt.publication === null) {
    throw new WorkError('INVALID_OUTCOME', 'An uncertain publication requires a saved intent');
  }
  const manual = input.state === 'needs_human';
  const item = manual ? { ...snapshot.item, assignee: NEEDS_HUMAN } : snapshot.item;
  const result = FixResultSchema.parse({
    ...outcome,
    item,
    trigger: attempt.trigger,
    attemptId: attempt.id,
    pr: known.success ? known.data : outcome.pr,
    reason: outcome.reason === null ? null : redact(outcome.reason),
    routing:
      outcome.routing === null
        ? null
        : {
            ...outcome.routing,
            ...(outcome.routing.kind === 'ask'
              ? { question: redact(outcome.routing.question) }
              : {}),
            ...(outcome.routing.kind === 'needs_human'
              ? { reason: redact(outcome.routing.reason) }
              : {}),
          },
  });
  await fenceWork(tx, caller, id, snapshot, {
    ...(manual ? { assignee: NEEDS_HUMAN } : {}),
    ...(input.state === 'uncertain' ? {} : { activeAttemptId: null }),
  });
  await fenceAttempt(
    tx,
    caller,
    attempt,
    { state: input.state, result: result as never, leaseUntil: null },
    now === undefined ? undefined : (m) => m.leaseUntil.gt(now),
  );
  await recordResult(tx, caller, id, result);
  await audit.appendInTx(
    tx,
    caller.projectId,
    workAudit(caller, id, 'finished', {
      version: snapshot.version + 1,
      attemptId: attempt.id,
      state: input.state,
    }),
  );
  return result;
}
