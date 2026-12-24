import type { Models } from '../prisma/contract.d.js';

export const ACTION_CLAIM_SELECT = [
  'tokenId',
  'actionId',
  'requestHash',
  'service',
  'incidentId',
  'state',
  'result',
] as const satisfies readonly (keyof Models.public_ActionClaim)[];

export type ActionClaimRow = Pick<Models.public_ActionClaim, (typeof ACTION_CLAIM_SELECT)[number]>;
