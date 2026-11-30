import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { redact } from '@graveshift/redactor';

import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { inAuditTransaction } from '../audit/audit.transaction';
import { PrismaService } from '../infra/prisma.service';
import type { GithubVerifiedRepo } from './github-oauth';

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
  async listForProject(projectId: string) {
    const links = await this.db.githubServiceLink.findMany({
      where: { projectId },
      orderBy: { service: 'asc' },
      select: {
        service: true,
        repository: {
          select: {
            id: true,
            githubId: true,
            installationId: true,
            fullName: true,
            private: true,
            accessible: true,
            autoIssues: true,
            publicConfirmed: true,
          },
        },
      },
    });
    return links.map(({ service, repository }) => ({ service, repository }));
  }

  /** Return the Project's service mapping, including lost access, so callers fail closed. */
  async forService(projectId: string, service: string) {
    const link = await this.db.githubServiceLink.findFirst({
      where: { projectId, service },
      select: {
        repository: {
          select: {
            id: true,
            githubId: true,
            installationId: true,
            fullName: true,
            private: true,
            accessible: true,
            autoIssues: true,
            publicConfirmed: true,
          },
        },
      },
    });
    return link?.repository;
  }

  /** One pending authorization per Account and Project bounds storage and replaces stale attempts. */
  async saveState(input: GithubPending): Promise<void> {
    await this.db.githubAuthState.upsert({
      where: { accountId_projectId: { accountId: input.accountId, projectId: input.projectId } },
      create: input,
      update: input,
    });
  }

  /** Spend a live state exactly once, including across concurrent API instances. */
  async consumeState(stateHash: string, now: Date): Promise<GithubPending | undefined> {
    return this.db.$transaction(async (tx) => {
      const state = await tx.githubAuthState.findUnique({ where: { stateHash } });
      if (state === null) return undefined;
      const consumed = await tx.githubAuthState.deleteMany({
        where: { stateHash, expiresAt: { gt: now } },
      });
      return consumed.count === 1 ? state : undefined;
    });
  }

  /** Check membership while it is locked, then record the verified repository and service. */
  async link(
    state: GithubPending,
    verified: GithubVerifiedRepo,
    authorize: (tx: Prisma.TransactionClient) => Promise<boolean>,
  ): Promise<void> {
    try {
      await inAuditTransaction(this.db, async (tx) => {
        if (!(await authorize(tx)))
          throw new ForbiddenException('Project access is no longer valid');
        const prior = await tx.githubRepository.findUnique({
          where: {
            projectId_githubId: { projectId: state.projectId, githubId: verified.githubId },
          },
        });
        const mapped = await tx.githubServiceLink.findUnique({
          where: { projectId_service: { projectId: state.projectId, service: state.service } },
        });
        if (mapped && mapped.repositoryId !== prior?.id)
          throw new ConflictException('The service is already mapped to another repository');
        const repo = await tx.githubRepository.upsert({
          where: {
            projectId_githubId: { projectId: state.projectId, githubId: verified.githubId },
          },
          create: { ...verified, projectId: state.projectId, accessible: true },
          update: {
            installationId: verified.installationId,
            fullName: verified.fullName,
            private: verified.private,
            accessible: true,
            ...(!verified.private && prior?.publicConfirmed !== true ? { autoIssues: false } : {}),
          },
        });
        await tx.githubIssueLink.updateMany({
          where: { repositoryId: repo.id, state: 'blocked' },
          data: { state: 'pending', creationLeaseUntil: null },
        });
        if (!mapped) {
          await tx.githubServiceLink.create({
            data: { projectId: state.projectId, service: state.service, repositoryId: repo.id },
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
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('The repository or service changed concurrently');
      throw error;
    }
  }
}
