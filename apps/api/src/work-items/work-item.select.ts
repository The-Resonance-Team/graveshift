import type { Models } from '../prisma/contract.d.js';

export const WORK_ITEM_SELECT = [
  'id',
  'projectId',
  'title',
  'description',
  'successCriteria',
  'subtasks',
  'status',
  'priority',
  'assignee',
  'reporter',
  'startDate',
  'dueDate',
  'sprint',
  'parent',
  'labels',
  'team',
  'watchers',
  'severity',
  'service',
  'diagnosisRef',
  'diagnosis',
  'fixPriority',
  'draftPr',
  'activeAttemptId',
  'version',
] as const satisfies readonly (keyof Models.public_WorkItem)[];

export const FIX_ATTEMPT_SELECT = [
  'id',
  'projectId',
  'commandId',
  'workerId',
  'leaseUntil',
  'workItemId',
  'agent',
  'trigger',
  'state',
  'routingProgress',
  'params',
  'questionId',
  'result',
  'publication',
  'baseSha',
  'version',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof Models.public_FixAttempt)[];

export const WORK_COMMAND_SELECT = [
  'projectId',
  'commandId',
  'workItemId',
  'actor',
  'kind',
  'requestHash',
  'attemptId',
  'workVersion',
  'result',
] as const satisfies readonly (keyof Models.public_WorkCommand)[];

export type WorkRow = Pick<Models.public_WorkItem, (typeof WORK_ITEM_SELECT)[number]>;
export type AttemptRow = Pick<Models.public_FixAttempt, (typeof FIX_ATTEMPT_SELECT)[number]>;
export type CommandRow = Pick<Models.public_WorkCommand, (typeof WORK_COMMAND_SELECT)[number]>;
