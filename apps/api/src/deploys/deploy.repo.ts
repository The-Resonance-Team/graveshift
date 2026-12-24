import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { redact } from '@graveshift/redactor';
import { optionalFilters } from '@prisma/orm-postgres/orm-client';

import { inAuditTransaction } from '../audit/audit.transaction';
import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { PrismaService } from '../infra/prisma.service';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../prisma/contract.d.js';
type DeployRow = Scalars<Models.public_Deploy>;
import { AppendOnlyDeployError, type DeployRecord } from './deploy.types';

const toRecord = (row: DeployRow): DeployRecord => ({
  projectId: row.projectId,
  deploymentId: row.deploymentId,
  environment: row.environment,
  title: row.title,
  dateStarted: row.dateStarted.toISOString(),
  dateFinished: row.dateFinished?.toISOString() ?? null,
  url: row.url,
  closedAt: row.closedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

export interface DeployListFilter {
  deploymentId?: string | undefined;
  environment?: string | undefined;
}

/** Owns Deployment rows. No update or delete path exists except one closure transition. */
@Injectable()
export class DeployRepo {
  constructor(
    private readonly db: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
  ) {}

  /** Idempotency and event binding share one lookup: Project, SHA and Environment name. */
  async findByDeployment(
    projectId: string,
    deploymentId: string,
    environment: string,
  ): Promise<DeployRecord | undefined> {
    const row = await this.db.orm.public.Deploy.where({
      projectId,
      deploymentId,
      environment,
    }).first();
    return row === null ? undefined : toRecord(row);
  }

  async append(input: {
    projectId: string;
    environment: string;
    deploymentId: string;
    title: string;
    dateStarted: Date;
    dateFinished?: Date | undefined;
    url?: string | undefined;
    actor: string;
  }): Promise<DeployRecord> {
    return inAuditTransaction(this.db, async (tx) => {
      const row = await tx.orm.public.Deploy.create({
        projectId: input.projectId,
        environment: input.environment,
        deploymentId: input.deploymentId,
        title: input.title,
        dateStarted: input.dateStarted,
        dateFinished: input.dateFinished ?? null,
        url: input.url ?? null,
      });
      await this.audit.appendInTx(tx, input.projectId, {
        key: `deploy:created:${randomUUID()}`,
        actor: input.actor,
        type: 'deploy.created',
        payload: {
          deploymentId: input.deploymentId,
          projectId: input.projectId,
          title: redact(input.title),
          // Client-supplied text is redacted before it enters the append-only audit chain.
          environment: redact(input.environment),
        },
      });
      return toRecord(row);
    });
  }

  async list(projectId?: string, filter: DeployListFilter = {}): Promise<DeployRecord[]> {
    // Order by the columns of deploys_project_id_created_at_id_idx so a filtered
    // list uses the index instead of a sort.
    const rows = await this.db.orm.public.Deploy.with(
      (q) => projectId !== undefined && q.where({ projectId }),
    )
      .with(optionalFilters(filter))
      .orderBy([(m) => m.createdAt.desc(), (m) => m.id.asc()])
      .all();
    return rows.map(toRecord);
  }

  /** Closes the first Deployment for this SHA in one Environment. Later events write no entry. */
  async closeFirst(projectId: string, deploymentId: string, environment: string): Promise<boolean> {
    return inAuditTransaction(this.db, async (tx) => {
      const closed = await tx.orm.public.Deploy.where({
        projectId,
        deploymentId,
        closedAt: null,
        environment,
      }).updateAndCount({ closedAt: new Date() });
      if (closed === 0) return false;
      await this.audit.appendInTx(tx, projectId, {
        key: `deployment:closed:${randomUUID()}`,
        actor: 'daemon',
        type: 'deployment.closed',
        payload: { deploymentId, projectId, environment: redact(environment) },
      });
      return true;
    });
  }

  /** The poll uses these keys to stop serving events for a closed Deployment only. */
  async listClosed(
    projectId: string,
  ): Promise<Array<{ deploymentId: string; environment: string }>> {
    const rows = await this.db.orm.public.Deploy.where({ projectId })
      .where((m) => m.closedAt.isNotNull())
      .select('deploymentId', 'environment')
      .all();
    return rows.map((row) => ({
      deploymentId: row.deploymentId,
      environment: row.environment,
    }));
  }

  /** Repository rule: a Deployment cannot be changed except by closeFirst above. */
  update(): never {
    throw new AppendOnlyDeployError();
  }

  /** Repository rule: a Deployment can never be removed. */
  delete(): never {
    throw new AppendOnlyDeployError();
  }
}
