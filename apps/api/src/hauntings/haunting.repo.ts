import { prepareRecordedHaunting, type RecordedHaunting } from '@graveshift/core/recorded';
import { redact } from '@graveshift/redactor';
import { Inject, Injectable } from '@nestjs/common';

import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { inAuditTransaction } from '../audit/audit.transaction';
import { openingDeploymentPair } from '../deploys/deployment-closure';
import { PrismaService } from '../infra/prisma.service';
import { HauntingConflict } from './haunting.errors';
import { appliedSeq, hauntingData, mergeRecorded, toRecordedHaunting } from './haunting.mapper';
import { HAUNTING_SELECT } from './haunting.select';

@Injectable()
export class HauntingRepo {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
  ) {}

  async upsert(
    projectId: string,
    eventId: string,
    input: RecordedHaunting,
    eventEnvironment?: string | null,
  ): Promise<RecordedHaunting> {
    const view = prepareRecordedHaunting(input);
    const deploymentId = view.deploymentId ?? null;
    if (view.detections.some((entry) => entry.projectId !== projectId))
      throw new HauntingConflict();
    return inAuditTransaction(this.prisma, async (tx) => {
      const entry = await this.audit.appendInTx(tx, projectId, {
        key: `haunting:${eventId}`,
        actor: 'daemon',
        type: 'haunting.recorded',
        incidentId: view.incident.id,
        payload: {
          view: {
            ...view,
            deploymentEnvironment:
              view.deploymentEnvironment === null || view.deploymentEnvironment === undefined
                ? null
                : redact(view.deploymentEnvironment),
          },
          deploymentId,
        },
      });
      const where = { projectId, id: view.incident.id };
      const row = await tx.orm.public.Haunting.where(where)
        .select(...HAUNTING_SELECT)
        .first();
      const prior = row ? toRecordedHaunting(row) : undefined;
      if (row && entry.seq <= appliedSeq(row)) return toRecordedHaunting(row);
      if (
        prior &&
        (prior.incident.service !== view.incident.service ||
          prior.incident.openedAt !== view.incident.openedAt ||
          Date.parse(view.incident.updatedAt) < Date.parse(prior.incident.updatedAt))
      )
        throw new HauntingConflict();
      const recorded = mergeRecorded(prior, view);
      const pair = openingDeploymentPair(prior, view, eventEnvironment);
      const data = hauntingData({ ...recorded, ...pair }, entry.seq);
      const saved = await tx.orm.public.Haunting.select(...HAUNTING_SELECT).upsert({
        create: { projectId, ...data } as never,
        update: data as never,
      });
      return toRecordedHaunting(saved);
    });
  }

  async list(projectId: string, limit = 50): Promise<RecordedHaunting[]> {
    const rows = await this.prisma.orm.public.Haunting.where({ projectId })
      .orderBy([(m) => m.openedAt.desc(), (m) => m.id.asc()])
      .limit(limit)
      .select(...HAUNTING_SELECT)
      .all();
    return rows.map(toRecordedHaunting);
  }

  async get(projectId: string, id: string): Promise<RecordedHaunting | undefined> {
    const row = await this.prisma.orm.public.Haunting.where({ projectId, id })
      .select(...HAUNTING_SELECT)
      .first();
    return row ? toRecordedHaunting(row) : undefined;
  }

  async context(projectId: string, service: string, diagnosisRef: string) {
    const row = await this.prisma.orm.public.Haunting.where({ projectId, service })
      .where((m, { fns }) =>
        fns.eq(fns.raw`${m.diagnosis} ->> 'id'`.returns('pg/text@1'), diagnosisRef),
      )
      .orderBy([(m) => m.updatedAt.desc(), (m) => m.id.asc()])
      .select(...HAUNTING_SELECT)
      .first();
    return row ? toRecordedHaunting(row) : undefined;
  }

  async active(projectId: string, service: string): Promise<RecordedHaunting | null> {
    const row = await this.prisma.orm.public.Haunting.where({ projectId, service })
      .where((m) => m.state.notIn(['resolved', 'dismissed']))
      .orderBy([(m) => m.openedAt.asc(), (m) => m.id.asc()])
      .select(...HAUNTING_SELECT)
      .first();
    return row ? toRecordedHaunting(row) : null;
  }
}
