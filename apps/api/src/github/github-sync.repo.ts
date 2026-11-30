import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Diagnosis, PrRef, WorkItem } from '@graveshift/core';

import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { inAuditTransaction } from '../audit/audit.transaction';
import { PrismaService } from '../infra/prisma.service';
import { issueBody, issueTitle, prCommentBody } from './github-issue.body';

export const issueMarker = (projectId: string, workItemId: string) =>
  `graveshift:${createHash('sha256')
    .update(JSON.stringify([projectId, workItemId]))
    .digest('hex')}`;
export const prMarker = (projectId: string, workItemId: string, number: number) =>
  `graveshift-pr:${createHash('sha256')
    .update(JSON.stringify([projectId, workItemId, number]))
    .digest('hex')}`;

const lease = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const expired = (now: Date) => ({
  OR: [{ creationLeaseUntil: null }, { creationLeaseUntil: { lt: now } }],
});

@Injectable()
export class GithubSyncRepo {
  constructor(
    private readonly db: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
  ) {}

  async ensureInTx(
    tx: Prisma.TransactionClient,
    input: { projectId: string; item: WorkItem; diagnosis: Diagnosis },
  ): Promise<void> {
    const link = await tx.githubServiceLink.findUnique({
      where: { projectId_service: { projectId: input.projectId, service: input.item.service } },
      include: { repository: true },
    });
    const repo = link?.repository;
    if (
      repo === undefined ||
      !repo.accessible ||
      !repo.autoIssues ||
      (!repo.private && !repo.publicConfirmed)
    )
      return;
    const marker = issueMarker(input.projectId, input.item.id);
    await tx.githubIssueLink.createMany({
      data: {
        projectId: input.projectId,
        workItemId: input.item.id,
        repositoryId: repo.id,
        incidentId: input.diagnosis.incidentId,
        marker,
        issueTitle: issueTitle(input.item),
        issueBody: issueBody({ ...input, marker }),
      },
      skipDuplicates: true,
    });
  }

  async updateSettings(input: {
    accountId: string;
    projectId: string;
    service: string;
    autoIssues: boolean;
    confirmPublic: boolean;
    authorize: (tx: Prisma.TransactionClient) => Promise<boolean>;
  }): Promise<void> {
    try {
      await inAuditTransaction(this.db, async (tx) => {
        if (!(await input.authorize(tx)))
          throw new ForbiddenException('Project access is no longer valid');
        const link = await tx.githubServiceLink.findUnique({
          where: { projectId_service: { projectId: input.projectId, service: input.service } },
          include: { repository: true },
        });
        const repo = link?.repository;
        if (repo === undefined || !repo.accessible)
          throw new ForbiddenException('The repository is not available');
        if (input.autoIssues && !repo.private && !input.confirmPublic)
          throw new ForbiddenException('Public repository issue creation needs confirmation');
        const publicConfirmed = repo.private ? false : repo.publicConfirmed || input.confirmPublic;
        await tx.githubRepository.update({
          where: { id: repo.id },
          data: { autoIssues: input.autoIssues, publicConfirmed },
        });
        if (input.autoIssues)
          await tx.githubIssueLink.updateMany({
            where: { repositoryId: repo.id, state: 'blocked' },
            data: { state: 'pending', creationLeaseUntil: null },
          });
        await this.audit.appendInTx(tx, input.projectId, {
          key: `github:issue-settings:${randomUUID()}`,
          actor: input.accountId,
          type: 'github.issue_settings_updated',
          payload: {
            repositoryId: repo.id,
            service: input.service,
            autoIssues: input.autoIssues,
            private: repo.private,
            publicConfirmed,
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('Repository settings changed concurrently');
      throw error;
    }
  }

  async claimCreation(now = new Date()) {
    const candidate = await this.db.githubIssueLink.findFirst({
      where: { state: { in: ['pending', 'creating'] }, issueNumber: null, ...expired(now) },
      orderBy: { createdAt: 'asc' },
    });
    if (candidate === null) return undefined;
    const claimed = await this.db.githubIssueLink.updateMany({
      where: {
        id: candidate.id,
        state: { in: ['pending', 'creating'] },
        issueNumber: null,
        ...expired(now),
      },
      data: { state: 'creating', creationLeaseUntil: lease(2), creationAttempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return undefined;
    return this.db.githubIssueLink.findUnique({
      where: { id: candidate.id },
      include: { repository: true },
    });
  }

  async completeCreation(id: string, issue: { number: number; url: string }) {
    await this.db.githubIssueLink.update({
      where: { id },
      data: {
        issueNumber: issue.number,
        issueUrl: issue.url,
        state: 'open',
        creationLeaseUntil: null,
      },
    });
  }

  async releaseCreation(id: string) {
    await this.db.githubIssueLink.update({
      where: { id },
      data: { state: 'pending', creationLeaseUntil: null },
    });
  }

  async blockCreation(id: string) {
    await this.db.githubIssueLink.update({
      where: { id },
      data: { state: 'blocked', creationLeaseUntil: null },
    });
  }

  async setDesiredState(projectId: string, incidentId: string, state: 'open' | 'closed') {
    await this.db.githubIssueLink.updateMany({
      where: { projectId, incidentId },
      data: { desiredState: state },
    });
  }

  async claimState(now = new Date()) {
    const candidate = await this.db.githubIssueLink.findFirst({
      where: {
        desiredState: { in: ['open', 'closed'] },
        issueNumber: { not: null },
        ...expired(now),
      },
      orderBy: { updatedAt: 'asc' },
    });
    if (candidate === null) return undefined;
    const claimed = await this.db.githubIssueLink.updateMany({
      where: {
        id: candidate.id,
        desiredState: { in: ['open', 'closed'] },
        issueNumber: { not: null },
        ...expired(now),
      },
      data: { creationLeaseUntil: lease(2) },
    });
    if (claimed.count !== 1) return undefined;
    return this.db.githubIssueLink.findUnique({
      where: { id: candidate.id },
      include: { repository: true },
    });
  }

  async releaseState(id: string) {
    await this.db.githubIssueLink.update({ where: { id }, data: { creationLeaseUntil: null } });
  }

  async completeState(id: string, state: 'open' | 'closed') {
    await this.db.githubIssueLink.update({
      where: { id },
      data: { state, desiredState: null, creationLeaseUntil: null },
    });
  }

  async recordPrInTx(
    tx: Prisma.TransactionClient,
    projectId: string,
    workItemId: string,
    pr: PrRef,
  ) {
    const link = await tx.githubIssueLink.findUnique({
      where: { projectId_workItemId: { projectId, workItemId } },
      include: { repository: true },
    });
    if (link === null) return;
    if (
      link.repository.fullName.toLowerCase() !== pr.repo.toLowerCase() ||
      !link.repository.accessible
    )
      throw new ConflictException('The pull request repository does not match the issue link');
    const marker = prMarker(projectId, workItemId, pr.number);
    if (prCommentBody({ marker, ...pr }) === undefined)
      throw new ConflictException('The pull request URL is invalid');
    if (link.prNumber !== null && link.prNumber !== pr.number)
      throw new ConflictException('A different pull request is already linked');
    await tx.githubIssueLink.update({
      where: { id: link.id },
      data: { prNumber: pr.number, prUrl: pr.url, prCommentLeaseUntil: null },
    });
  }

  async claimComment(now = new Date()) {
    const commentExpired = {
      OR: [{ prCommentLeaseUntil: null }, { prCommentLeaseUntil: { lt: now } }],
    };
    const candidate = await this.db.githubIssueLink.findFirst({
      where: {
        issueNumber: { not: null },
        prNumber: { not: null },
        prCommentedAt: null,
        repository: { accessible: true },
        ...commentExpired,
      },
      orderBy: { updatedAt: 'asc' },
    });
    if (candidate === null) return undefined;
    const claimed = await this.db.githubIssueLink.updateMany({
      where: {
        id: candidate.id,
        issueNumber: { not: null },
        prNumber: { not: null },
        prCommentedAt: null,
        ...commentExpired,
      },
      data: { prCommentLeaseUntil: lease(2) },
    });
    if (claimed.count !== 1) return undefined;
    return this.db.githubIssueLink.findUnique({
      where: { id: candidate.id },
      include: { repository: true },
    });
  }

  async completeComment(id: string) {
    await this.db.githubIssueLink.update({
      where: { id },
      data: { prCommentedAt: new Date(), prCommentLeaseUntil: null },
    });
  }

  async releaseComment(id: string) {
    await this.db.githubIssueLink.update({ where: { id }, data: { prCommentLeaseUntil: null } });
  }
}
