import type { AuditDraft } from '@graveshift/core';

import type { Models } from '../prisma/contract.d.js';
import type { CredentialMetadata, CredentialRecord } from './auth.types';
import { CREDENTIAL_SELECT } from './credential.select';

type MetadataRow = Pick<Models.public_Credential, (typeof CREDENTIAL_SELECT.metadata)[number]>;
type VerifyRow = Pick<Models.public_Credential, (typeof CREDENTIAL_SELECT.verify)[number]>;

export function toMetadata(row: MetadataRow): CredentialMetadata {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    // CHECK enforces non-null elements in this scalar list column.
    scopes: (row.scopes ?? []) as string[],
    service: row.service,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

export function toCredential(row: VerifyRow): CredentialRecord {
  return {
    ...toMetadata(row),
    prefix: row.prefix,
    hash: row.hash,
    clientId: row.clientId,
    projectId: row.projectId,
    expirationAuditedAt: row.expirationAuditedAt?.toISOString() ?? null,
  };
}

export function credentialAudit(
  record: CredentialRecord,
  event: 'issued' | 'revoked' | 'expired',
): AuditDraft {
  return {
    key: `credential:${record.id}:${event}`,
    actor: record.clientId,
    type: `credential.${event}`,
    payload: { credentialId: record.id, kind: record.kind, expiresAt: record.expiresAt },
  };
}
