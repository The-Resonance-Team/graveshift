import type { Models } from '../prisma/contract.d.js';

const metadata = [
  'id',
  'kind',
  'name',
  'scopes',
  'service',
  'createdAt',
  'expiresAt',
  'revokedAt',
  'expirationAuditedAt',
] as const satisfies readonly (keyof Models.public_Credential)[];

const verify = [
  ...metadata,
  'projectId',
  'clientId',
  'prefix',
  'hash',
] as const satisfies readonly (keyof Models.public_Credential)[];

export const CREDENTIAL_SELECT = { metadata, verify };
