import {
  WorkError,
  type Abandon,
  type AbortPublication,
  type CreatedWorkResult,
  type FromHaunting,
  type ApplyAnswer,
  type BeginPublication,
  type CanonicalWorkRef,
  type ClaimFix,
  type ClaimResult,
  type FinishAttempt,
  type FixResult,
  type Heartbeat,
  type HeartbeatResult,
  type RecordPublication,
  type SaveQuestion,
  type SaveTriage,
  type TriageSaveResult,
  type WorkCaller,
  type WorkOutcome,
  type WorkRequest,
  type WorkSnapshot,
} from '@graveshift/work';
import { Inject, Injectable } from '@nestjs/common';
import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { subHours } from 'date-fns';
import type { WorkItem } from '@graveshift/core';

import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { inAuditTransaction } from '../audit/audit.transaction';
import { PrismaService } from '../infra/prisma.service';
import { ProjectGrant } from '../internal/project-grant';
import { advisoryLock } from '../prisma/raw';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';
import { hauntingWorkId, type HauntingWork } from './work-haunting.mapper';
import { claimFix, saveTriage } from './work-item.admission';
import { toWorkItem, workAudit } from './work-item.mapper';
import { WORK_AGENTS, type WorkAgents } from './work-item.policy';
import { beginPublication, finishAttempt, recordPublication } from './work-item.publication';
import { applyAnswer, saveQuestion } from './work-item.questions';
import { abandon, abortPublication, heartbeat } from './work-item.recovery';
import { WORK_ITEM_SELECT } from './work-item.select';
import { commandReceipt, loadWork, recordedOutcome } from './work-item.state';
import type { WorkItemListResponse, WorkListQuery, WorkStateCall } from './work-item.types';

@Injectable()
export class WorkItemRepo {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
    @Inject(WORK_AGENTS) private readonly agents: WorkAgents,
    private readonly grant: ProjectGrant,
  ) {}

  private async project(projectId: string): Promise<void> {
    try {
      await this.grant.assert(projectId);
    } catch {
      throw new WorkError('PROJECT_FORBIDDEN', 'This project is not granted to this integration');
    }
  }

  async findByHaunting(projectId: string, incidentId: string): Promise<WorkItem | undefined> {
    await this.project(projectId);
    const row = await this.prisma.orm.public.WorkItem.where({
      projectId,
      id: hauntingWorkId(projectId, incidentId),
    })
      .select(...WORK_ITEM_SELECT)
      .first();
    return row === null ? undefined : toWorkItem(row);
  }

  async createFromHaunting(
    input: FromHaunting,
    prepared: HauntingWork,
    onCreated?: (tx: PostgresTransactionContext<Contract>) => Promise<void>,
  ): Promise<CreatedWorkResult> {
    await this.project(input.projectId);
    const id = hauntingWorkId(input.projectId, input.incidentId);
    if (id !== prepared.item.id || prepared.diagnosis.incidentId !== input.incidentId) {
      throw new WorkError('INVALID_OUTCOME', 'The Work item must refer to the verified Haunting');
    }
    return inAuditTransaction(this.prisma, async (tx) => {
      const { draftPr, ...item } = prepared.item;
      const created = await tx.orm.public.WorkItem.createAndCount(
        [
          {
            ...item,
            projectId: input.projectId,
            startDate: null,
            dueDate: null,
            draftPr: draftPr ?? null,
            diagnosis: prepared.diagnosis as never,
          },
        ],
        { onConflict: 'skip' },
      );
      const current = await loadWork(tx, { projectId: input.projectId, id });
      if (created !== 0) {
        await this.audit.appendInTx(tx, input.projectId, {
          key: `work:created:${id}`,
          actor: 'wraith',
          type: 'work.created',
          incidentId: input.incidentId,
          payload: { workItemId: id, eventId: input.eventId },
        });
        await onCreated?.(tx);
      }
      return { item: current.item, created: created !== 0 };
    });
  }

  async publicationCount(projectId: string): Promise<number> {
    await this.project(projectId);
    // Later recovery updates keep an old publication in this conservative admission window.
    const result = await this.prisma.orm.public.FixAttempt.where({ projectId })
      .where((m) => m.publication.isNotNull())
      .where((m) => m.updatedAt.gte(subHours(new Date(), 1)))
      .aggregate((a) => ({ total: a.count() }));
    return result.total;
  }

  async list(projectId: string, query: WorkListQuery): Promise<WorkItemListResponse> {
    await this.project(projectId);
    const { offset, limit, ...filters } = query;
    return this.prisma.transaction(
      async (tx) => {
        const items = tx.orm.public.WorkItem.where({ projectId }).with(optionalFilters(filters));
        const [rows, total] = await Promise.all([
          items
            .orderBy([(w) => w.fixPriority.asc(), (w) => w.title.asc(), (w) => w.id.asc()])
            .offset(offset)
            .limit(limit)
            .select(...WORK_ITEM_SELECT)
            .all(),
          items.aggregate((a) => ({ total: a.count() })),
        ]);
        return { items: rows.map(toWorkItem), total: total.total, offset, limit };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async read(ref: CanonicalWorkRef): Promise<WorkSnapshot> {
    await this.project(ref.projectId);
    return this.prisma.transaction((tx) => loadWork(tx, ref), {
      isolationLevel: 'RepeatableRead',
    });
  }

  async replay({
    caller,
    id,
    input: request,
  }: WorkStateCall<WorkRequest>): Promise<WorkOutcome | null> {
    await this.project(caller.projectId);
    return inAuditTransaction(this.prisma, async (tx) => {
      await this.lockCommand(tx, caller);
      const receipt = await commandReceipt(tx, caller, id, request);
      if (receipt === null) return null;
      const outcome = recordedOutcome(receipt);
      if (outcome === null && receipt.attemptId !== null) {
        throw new WorkError('COMMAND_IN_PROGRESS', 'This command already has a Fix attempt');
      }
      return outcome;
    });
  }

  saveTriage({ caller, id, input }: WorkStateCall<SaveTriage>): Promise<TriageSaveResult> {
    return this.change(caller, (tx) => saveTriage(tx, this.audit, this.agents, caller, id, input));
  }

  claim({ caller, id, input }: WorkStateCall<ClaimFix>): Promise<ClaimResult> {
    return this.change(caller, (tx) => claimFix(tx, this.audit, this.agents, caller, id, input));
  }

  saveQuestion({ caller, id, input }: WorkStateCall<SaveQuestion>): Promise<FixResult> {
    return this.change(caller, (tx) =>
      saveQuestion(tx, this.audit, this.agents, caller, id, input),
    );
  }

  applyAnswer({ caller, id, input }: WorkStateCall<ApplyAnswer>): Promise<ClaimResult> {
    return this.change(caller, (tx) => applyAnswer(tx, this.audit, this.agents, caller, id, input));
  }

  beginPublication({ caller, id, input }: WorkStateCall<BeginPublication>): Promise<WorkSnapshot> {
    return this.change(caller, (tx) => beginPublication(tx, this.audit, caller, id, input));
  }

  async recordPublication({
    caller,
    id,
    input,
    onRecorded,
  }: WorkStateCall<RecordPublication> & {
    onRecorded?: (tx: PostgresTransactionContext<Contract>) => Promise<void>;
  }): Promise<WorkSnapshot> {
    const snapshot = await this.change(caller, async (tx) => {
      const saved = await recordPublication(tx, caller, id, input);
      await onRecorded?.(tx);
      return saved;
    });
    // The pre-effect intent is audited. Retain the known remote result before this later handoff.
    await this.audit.append(
      caller.projectId,
      workAudit(caller, id, 'publication_recorded', {
        version: snapshot.version,
        attemptId: input.attemptId,
        state: 'publishing',
      }),
    );
    return snapshot;
  }

  finish({ caller, id, input }: WorkStateCall<FinishAttempt>): Promise<FixResult> {
    return this.change(caller, (tx) => finishAttempt(tx, this.audit, caller, id, input));
  }

  heartbeat({ caller, id, input }: WorkStateCall<Heartbeat>): Promise<HeartbeatResult> {
    return this.change(caller, (tx) => heartbeat(tx, caller, id, input));
  }

  abandon({ caller, id, input }: WorkStateCall<Abandon>): Promise<FixResult> {
    return this.change(caller, (tx) => abandon(tx, this.audit, caller, id, input));
  }

  abortPublication({ caller, id, input }: WorkStateCall<AbortPublication>): Promise<FixResult> {
    return this.change(caller, (tx) => abortPublication(tx, this.audit, caller, id, input));
  }

  private async lockCommand(
    tx: PostgresTransactionContext<Contract>,
    caller: WorkCaller,
  ): Promise<void> {
    const owner = JSON.stringify(['work-command', caller.projectId, caller.commandId]);
    await advisoryLock(tx, owner);
  }

  private async change<Result>(
    caller: WorkCaller,
    task: (tx: PostgresTransactionContext<Contract>) => Promise<Result>,
  ): Promise<Result> {
    await this.project(caller.projectId);
    return inAuditTransaction(this.prisma, async (tx) => {
      await this.lockCommand(tx, caller);
      return task(tx);
    });
  }
}
