import type { Models } from '../prisma/contract.d.js';

export const AUDIT_SELECT = [
  'seq',
  'at',
  'actor',
  'eventType',
  'incidentId',
  'payload',
  'prevHash',
  'hash',
] as const satisfies readonly (keyof Models.public_AuditEntry)[];

export type AuditRow = Pick<Models.public_AuditEntry, (typeof AUDIT_SELECT)[number]>;
