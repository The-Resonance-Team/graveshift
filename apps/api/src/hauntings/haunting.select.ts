import type { Models } from '../prisma/contract.d.js';

export const HAUNTING_SELECT = [
  'projectId',
  'id',
  'service',
  'state',
  'incident',
  'diagnosis',
  'detections',
  'pr',
  'timeline',
  'deploymentId',
  'deploymentEnvironment',
  'openedAt',
  'updatedAt',
] as const satisfies readonly (keyof Models.public_Haunting)[];

export type HauntingRow = Pick<Models.public_Haunting, (typeof HAUNTING_SELECT)[number]>;
