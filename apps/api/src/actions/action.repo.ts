import * as claims from '@graveshift/actuator/claims';
import { Inject, Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import { subMinutes } from 'date-fns';

import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import * as config from '../config/boot.config';
import { PrismaService } from '../infra/prisma.service';
import { ProjectGrant } from '../internal/project-grant';
import { advisoryLock, databaseNow } from '../prisma/raw';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../prisma/contract.d.js';
import { ActionProjectError } from './action.errors';
import { ACTION_CLAIM_SELECT } from './action.select';
import type { ClaimActionDto } from './dto/claim-action.dto';
import type { CompleteActionDto } from './dto/complete-action.dto';

@Injectable()
export class ActionRepo {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
    @Inject(config.bootConfig.KEY) private readonly boot: Pick<
      config.RootBootConfig,
      'policy' | 'mode'
    >,
    private readonly grant: ProjectGrant,
  ) {}

  claim(input: ClaimActionDto): Promise<claims.ClaimResult> {
    return this.change(input.projectId, async (tx, at) => {
      const { request, requestHash } = input.claim;
      const { action, approval } = request;
      if (requestHash !== claims.requestHash(request))
        return { kind: 'denied', reason: 'request_hash_mismatch' };
      const prior = await tx.orm.public.ActionClaim.where({ projectId: input.projectId })
        .where((m) => or(m.tokenId.eq(approval.tokenId), m.actionId.eq(action.id)))
        .select(...ACTION_CLAIM_SELECT)
        .first();
      if (prior) {
        if (prior.requestHash !== requestHash || prior.tokenId !== approval.tokenId)
          return { kind: 'uncertain' };
        const result = claims.RuntimeOutcomeSchema.safeParse(prior.result);
        return prior.state === 'completed' && result.success
          ? { kind: 'known', result: result.data }
          : { kind: 'uncertain' };
      }
      const invalid = claims.approvalReason(request, this.boot.policy, at.getTime());
      if (invalid) return { kind: 'denied', reason: invalid };
      const { total: count } = await tx.orm.public.ActionClaim.where({
        projectId: input.projectId,
        service: action.service,
      })
        .where((m) => or(m.admittedAt.gt(subMinutes(at, 10)), m.state.eq('admitted')))
        .aggregate((a) => ({ total: a.count() }));
      const denied = claims.runtimeDecision(this.boot.policy, request, count, this.boot.mode);
      if (denied) return { kind: 'denied', reason: denied };
      await tx.orm.public.ActionClaim.create({
        projectId: input.projectId,
        tokenId: approval.tokenId,
        actionId: action.id,
        requestHash,
        service: action.service,
        incidentId: action.incidentId,
        state: 'admitted',
        admittedAt: at,
        expiresAt: new Date(approval.expiresAt),
      });
      await this.audit.appendInTx(tx, input.projectId, claims.claimAudit(input.claim));
      return { kind: 'claimed' };
    });
  }

  complete(input: CompleteActionDto): Promise<claims.CompletionResult> {
    return this.change(input.projectId, async (tx, at) => {
      const completion = input.completion;
      const where = { projectId: input.projectId, tokenId: completion.tokenId };
      const prior = await tx.orm.public.ActionClaim.where(where)
        .select(...ACTION_CLAIM_SELECT)
        .first();
      if (
        !prior ||
        prior.actionId !== completion.actionId ||
        prior.requestHash !== completion.requestHash
      ) {
        return { kind: 'uncertain' };
      }
      if (prior.state === 'completed') {
        const result = claims.RuntimeOutcomeSchema.safeParse(prior.result);
        return result.success ? { kind: 'known', result: result.data } : { kind: 'uncertain' };
      }
      const updated = await tx.orm.public.ActionClaim.where({
        ...where,
        state: 'admitted',
        requestHash: completion.requestHash,
      }).updateAndCount({
        state: 'completed',
        result: completion.result as never,
        completedAt: at,
      });
      if (updated !== 1) return { kind: 'uncertain' };
      await this.audit.appendInTx(
        tx,
        input.projectId,
        claims.completionAudit(completion, prior.service, prior.incidentId),
      );
      return { kind: 'completed' };
    });
  }

  private async change<Result>(
    projectId: string,
    task: (tx: PostgresTransactionContext<Contract>, at: Date) => Promise<Result>,
  ): Promise<Result> {
    try {
      await this.grant.assert(projectId);
    } catch {
      throw new ActionProjectError();
    }
    return this.prisma.transaction(
      async (tx) => {
        // Acquire the Audit chain project lock first. ReadCommitted then reads the latest committed claims after a wait.
        await advisoryLock(tx, projectId);
        const at = await databaseNow(tx);
        return task(tx, at);
      },
      {
        isolationLevel: 'ReadCommitted',
        timeout: 15_000,
      },
    );
  }
}
