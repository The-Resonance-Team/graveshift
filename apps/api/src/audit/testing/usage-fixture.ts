import { GENESIS_HASH, hashEntry, type AuditDraft } from '@graveshift/core';

import type { PrismaService } from '../../infra/prisma.service';
import { normalizeDraft } from '../audit.mapper';
import { AUDIT_SELECT } from '../audit.select';

export const DATABASE_NOW = `statement_timestamp() AT TIME ZONE 'UTC'`;
export const UTC_DAY = `date_trunc('day', ${DATABASE_NOW})`;

/** Trusted SQL expression authored by tests, spliced literally into a raw query. */
export async function evaluateExpression(db: PrismaService, expression: string): Promise<Date> {
  const literal = db.client.raw
    .sql({ 0: expression } as unknown as TemplateStringsArray)
    .returns('pg/timestamp-date@1');
  const rows = await db.client.query(
    db.client.raw.sql`SELECT ${literal} AS at`.returnsRow({ at: 'pg/timestamp-date@1' }).build(),
  );
  const at = rows[0]?.at;
  if (at === undefined) throw new Error('The database did not return a fixture time.');
  return at;
}

/** Inserts historical facts with the production normalization and hash encoding. */
export async function usageEntry(
  db: PrismaService,
  input: Pick<AuditDraft, 'type' | 'payload' | 'incidentId'> & {
    projectId?: string;
    at?: Date | string | undefined;
  },
): Promise<void> {
  const projectId = input.projectId ?? 'project-1';
  const at =
    input.at instanceof Date ? input.at : await evaluateExpression(db, input.at ?? DATABASE_NOW);
  const draft = normalizeDraft({
    key: crypto.randomUUID(),
    actor: 'fixture',
    type: input.type,
    payload: input.payload,
    ...(input.incidentId === undefined ? {} : { incidentId: input.incidentId }),
  });
  const head = await db.orm.public.AuditEntry.where({ projectId })
    .select(...AUDIT_SELECT)
    .orderBy((m) => m.seq.desc())
    .first();
  const prevHash = head?.hash ?? GENESIS_HASH;
  const entry = {
    seq: (head?.seq ?? 0) + 1,
    at: at.toISOString(),
    actor: draft.actor,
    type: draft.type,
    payload: draft.payload,
    ...(draft.incidentId === undefined ? {} : { incidentId: draft.incidentId }),
  };
  await db.orm.public.AuditEntry.create({
    seq: entry.seq,
    at,
    actor: entry.actor,
    eventType: entry.type,
    incidentId: entry.incidentId ?? null,
    payload: entry.payload as never,
    prevHash,
    hash: hashEntry(entry, prevHash),
    projectId,
    eventKey: draft.key,
  });
}
