import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { redact } from '@graveshift/redactor';

import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { inAuditTransaction } from '../audit/audit.transaction';
import { PrismaService } from '../infra/prisma.service';
import type { Contract, Models } from '../prisma/contract.d.js';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { GithubVerifiedRepo } from './github-oauth';

const REPOSITORY_SELECT = [
  'id',
  'githubId',
  'installationId',
  'fullName',
  'private',
  'accessible',
  'autoIssues',
  'publicConfirmed',
] as const satisfies readonly (keyof Models.public_GithubRepository)[];

type RepositoryRow = Pick<Models.public_GithubRepository, (typeof REPOSITORY_SELECT)[number]>;

export interface GithubPending {
  stateHash: string;
  accountId: string;
  projectId: string;
  installationId: string;
  fullName: string;
  service: string;
  verifier: string;
  expiresAt: Date;
}

@Injectable()
export class GithubRepo {
  constructor(
    private readonly db: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
  ) {}

  /** List every service mapping for one Project, including lost access. */
  async listForProject(
    projectId: string,
  ): Promise<Array<{ service: string; repository: RepositoryRow }>> {
    const links = await this.db.orm.public.GithubServiceLink.where({ projectId })
      .include('repository', (r) => r.select(...REPOSITORY_SELECT))
      .orderBy((m) => m.service.asc())
      .all();
    return links.map(({ service, repository }) => {
      if (repository === null) throw new Error('Related row is missing');
      return { service, repository };
    });
  }

  /** Return the Project's service mapping, including lost access, so callers fail closed. */
  async forService(projectId: string, service: string): Promise<RepositoryRow | undefined> {
    const link = await this.db.orm.public.GithubServiceLink.where({ projectId, service })
      .include('repository', (r) => r.select(...REPOSITORY_SELECT))
      .first();
    if (link === null) return undefined;
    if (link.repository === null) throw new Error('Related row is missing');
    return link.repository;
  }

  /** One pending authorization per Account and Project bounds storage and replaces stale attempts. */
  async saveState(input: GithubPending): Promise<void> {
    await this.db.orm.public.GithubAuthState.upsert({
      create: input,
      update: input,
      conflictOn: ['accountId', 'projectId'],
    });
  }

  /** Spend a live state exactly once, including across concurrent API instances. */
  async consumeState(stateHash: string, now: Date): Promise<GithubPending | undefined> {
    return this.db.transaction(async (tx) => {
      const state = await tx.orm.public.GithubAuthState.where({ stateHash }).first();
      if (state === null) return undefined;
      const consumed = await tx.orm.public.GithubAuthState.where({ stateHash })
        .where((m) => m.expiresAt.gt(now))
        .deleteAndCount();
      return consumed === 1 ? state : undefined;
    });
  }

  /** Check membership while it is locked, then record the verified repository and service. */
  async link(
    state: GithubPending,
    verified: GithubVerifiedRepo,
    authorize: (tx: PostgresTransactionContext<Contract>) => Promise<boolean>,
  ): Promise<void> {
    try {
      await inAuditTransaction(this.db, async (tx) => {
        if (!(await authorize(tx)))
          throw new ForbiddenException('Project access is no longer valid');
        const where = { projectId: state.projectId, githubId: verified.githubId };
        const prior = await tx.orm.public.GithubRepository.where(where).first();
        const mapped = await tx.orm.public.GithubServiceLink.where({
          projectId: state.projectId,
          service: state.service,
        }).first();
        if (mapped && mapped.repositoryId !== prior?.id)
          throw new ConflictException('The service is already mapped to another repository');
        const repo = await tx.orm.public.GithubRepository.upsert({
          create: { ...verified, projectId: state.projectId, accessible: true },
          update: {
            installationId: verified.installationId,
            fullName: verified.fullName,
            private: verified.private,
            accessible: true,
            ...(!verified.private && prior?.publicConfirmed !== true ? { autoIssues: false } : {}),
          },
          conflictOn: ['projectId', 'githubId'],
        });
        await tx.orm.public.GithubIssueLink.where({
          repositoryId: repo.id,
          state: 'blocked',
        }).updateAndCount({ state: 'pending', creationLeaseUntil: null });
        if (!mapped) {
          await tx.orm.public.GithubServiceLink.create({
            projectId: state.projectId,
            service: state.service,
            repositoryId: repo.id,
          });
        }
        await this.audit.appendInTx(tx, state.projectId, {
          key: `github:link:${state.stateHash}`,
          actor: state.accountId,
          type: 'github.repository_linked',
          payload: {
            repositoryId: repo.id,
            githubId: verified.githubId,
            service: redact(state.service),
            private: verified.private,
          },
        });
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'sqlState' in error &&
        error.sqlState === '23505'
      )
        throw new ConflictException('The repository or service changed concurrently');
      throw error;
    }
  }
}
