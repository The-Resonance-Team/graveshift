import { AuditDraftSchema, AuditEntrySchema, canonical } from '@graveshift/core';
import { z } from 'zod';

import type { AuditRow } from './audit.select';

const payloadSchema = z.record(z.string(), z.json());

export function normalizeDraft(input: unknown) {
  const draft = AuditDraftSchema.parse(input);
  return {
    ...draft,
    payload: payloadSchema.parse(JSON.parse(JSON.stringify(draft.payload))),
  };
}

export function toAuditEntry(row: AuditRow) {
  const { incidentId } = row;
  return AuditEntrySchema.parse({
    type: row.eventType,
    seq: row.seq,
    at: row.at.toISOString(),
    actor: row.actor,
    payload: row.payload,
    prevHash: row.prevHash,
    hash: row.hash,
    ...(incidentId === null ? {} : { incidentId }),
  });
}

export function auditFacts(draft: Omit<ReturnType<typeof AuditDraftSchema.parse>, 'key'>) {
  return canonical([draft.actor, draft.type, draft.incidentId ?? null, draft.payload]);
}
