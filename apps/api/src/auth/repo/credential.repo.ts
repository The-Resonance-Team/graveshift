import { Inject, Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';

import { AUDIT_SINK, type AuditSink } from '../../audit/audit.sink';
import { PrismaService } from '../../infra/prisma.service';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models, Contract } from '../../prisma/contract.d.js';
type CredentialRow = Scalars<Models.public_Credential>;
import { advisoryLock } from '../../prisma/raw';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { CredentialRecord, Principal } from '../auth.types';

export const MAX_ACTIVE_CREDENTIALS = 10;

export class CredentialLimitError extends Error {
  constructor() {
    super('The active credential limit is reached');
    this.name = 'CredentialLimitError';
  }
}

export class CredentialConflictError extends Error {
  constructor() {
    super('The Sentry project id is already in use');
    this.name = 'CredentialConflictError';
  }
}

/** Domain verbs for the PostgreSQL credential table. */
export abstract class CredentialRepo {
  abstract list(principal: Principal): Promise<CredentialRecord[]>;
  abstract findByHash(hash: string): Promise<CredentialRecord | undefined>;
  abstract add(record: CredentialRecord): Promise<void>;
  abstract revoke(id: string, principal: Principal, at: string): Promise<boolean>;
  abstract recordExpiry(id: string, at: string): Promise<void>;
}

function toRecord(row: CredentialRow): CredentialRecord {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    prefix: row.prefix,
    hash: row.hash,
    clientId: row.clientId,
    projectId: row.projectId,
    // CHECK enforces non-null elements in this scalar list column.
    scopes: (row.scopes ?? []) as string[],
    service: row.service,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    expirationAuditedAt: row.expirationAuditedAt?.toISOString() ?? null,
  };
}

function credentialData(record: CredentialRecord) {
  return {
    ...record,
    createdAt: new Date(record.createdAt),
    expiresAt: record.expiresAt === null ? null : new Date(record.expiresAt),
    revokedAt: record.revokedAt === null ? null : new Date(record.revokedAt),
    expirationAuditedAt:
      record.expirationAuditedAt === null ? null : new Date(record.expirationAuditedAt),
  };
}

async function lockCredentialWrites(
  tx: PostgresTransactionContext<Contract>,
  projectId: string,
  clientId: string,
): Promise<void> {
  const key = `credential:${projectId}:${clientId}`;
  await advisoryLock(tx, key);
}

@Injectable()
export class PrismaCredentialRepo extends CredentialRepo {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
  ) {
    super();
  }

  async list(principal: Principal): Promise<CredentialRecord[]> {
    const rows = await this.prisma.orm.public.Credential.where({
      clientId: principal.clientId,
      projectId: principal.projectId,
    })
      .orderBy((m) => m.createdAt.desc())
      .all();
    return rows.map(toRecord);
  }

  async findByHash(hash: string): Promise<CredentialRecord | undefined> {
    const row = await this.prisma.orm.public.Credential.where({ hash }).first();
    return row === null ? undefined : toRecord(row);
  }

  async add(record: CredentialRecord): Promise<void> {
    await this.audit.transaction(async (tx) => {
      await lockCredentialWrites(tx, record.projectId, record.clientId);
      const now = new Date(record.createdAt);
      const { total: active } = await tx.orm.public.Credential.where({
        clientId: record.clientId,
        projectId: record.projectId,
        revokedAt: null,
      })
        .where((m) => or(m.expiresAt.isNull(), m.expiresAt.gt(now)))
        .aggregate((a) => ({ total: a.count() }));
      if (active >= MAX_ACTIVE_CREDENTIALS) throw new CredentialLimitError();

      try {
        await tx.orm.public.Credential.create(credentialData(record));
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'sqlState' in error &&
          error.sqlState === '23505'
        )
          throw new CredentialConflictError();
        throw error;
      }
      await this.audit.appendInTx(tx, record.projectId, {
        key: `credential:created:${record.id}`,
        actor: record.clientId,
        type: 'credential.created',
        payload: {
          credentialId: record.id,
          kind: record.kind,
          name: record.name,
          scopes: record.scopes,
          service: record.service,
          expiresAt: record.expiresAt,
        },
      });
    });
  }

  async revoke(id: string, principal: Principal, at: string): Promise<boolean> {
    return this.audit.transaction(async (tx) => {
      await lockCredentialWrites(tx, principal.projectId, principal.clientId);
      const record = await tx.orm.public.Credential.where({
        id,
        clientId: principal.clientId,
        projectId: principal.projectId,
      }).first();
      if (record === null) return false;
      if (record.revokedAt !== null) return true;

      const changed = await tx.orm.public.Credential.where({
        id,
        clientId: principal.clientId,
        projectId: principal.projectId,
        revokedAt: null,
      }).updateAndCount({ revokedAt: new Date(at) });
      if (changed === 0) return true;
      await this.audit.appendInTx(tx, record.projectId, {
        key: `credential:revoked:${record.id}`,
        actor: principal.clientId,
        type: 'credential.revoked',
        payload: { credentialId: record.id, kind: record.kind, name: record.name },
      });
      return true;
    });
  }

  async recordExpiry(id: string, at: string): Promise<void> {
    await this.audit.transaction(async (tx) => {
      const record = await tx.orm.public.Credential.where({ id }).first();
      if (
        record === null ||
        record.revokedAt !== null ||
        record.expirationAuditedAt !== null ||
        record.expiresAt === null ||
        record.expiresAt.getTime() > Date.parse(at)
      ) {
        return;
      }

      const changed = await tx.orm.public.Credential.where({
        id,
        revokedAt: null,
        expirationAuditedAt: null,
      })
        .where((m) => m.expiresAt.lte(new Date(at)))
        .updateAndCount({ expirationAuditedAt: new Date(at) });
      if (changed === 0) return;
      await this.audit.appendInTx(tx, record.projectId, {
        key: `credential:expired:${record.id}`,
        actor: 'system',
        type: 'credential.expired',
        payload: { credentialId: record.id, kind: record.kind, name: record.name },
      });
    });
  }
}
