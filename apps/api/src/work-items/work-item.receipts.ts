import {
  WorkError,
  triageResult,
  type FixAttempt,
  type FixResult,
  type WorkCaller,
} from '@graveshift/work';

import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';
import { commandReceipt } from './work-item.state';
import { WORK_COMMAND_SELECT } from './work-item.select';

export async function requireCommand(
  tx: PostgresTransactionContext<Contract>,
  caller: WorkCaller,
  id: string,
  attempt: FixAttempt,
): Promise<void> {
  const receipt = await commandReceipt(tx, caller, id);
  if (!receipt || receipt.attemptId !== attempt.id) {
    throw new WorkError('COMMAND_CONFLICT', 'This command does not own the Fix attempt');
  }
}

export async function recordResult(
  tx: PostgresTransactionContext<Contract>,
  caller: WorkCaller,
  id: string,
  result: FixResult,
): Promise<void> {
  const commands = await tx.orm.public.WorkCommand.where({
    projectId: caller.projectId,
    workItemId: id,
    attemptId: result.attemptId,
  })
    .select(...WORK_COMMAND_SELECT)
    .all();
  await Promise.all(
    commands.map(async (command) => {
      const outcome =
        command.kind === 'triage'
          ? { kind: 'triage' as const, result: triageResult(result) }
          : { kind: 'fix' as const, result };
      await tx.orm.public.WorkCommand.where({
        projectId: caller.projectId,
        commandId: command.commandId,
      }).updateFirst({ result: outcome as never });
    }),
  );
}
