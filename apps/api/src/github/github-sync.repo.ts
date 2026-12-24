import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import type { Diagnosis, PrRef, WorkItem } from '@graveshift/core';

import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { inAuditTransaction } from '../audit/audit.transaction';
import { PrismaService } from '../infra/prisma.service';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';

import type { Contract, Models } from '../prisma/contract.d.js';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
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
const claimedWithRepository = <
  Row extends { repository: Scalars<Models.public_GithubRepository> | null },
>(
  link: Row | null,
) => {
  if (link === null) return undefined;
  if (link.repository === null) throw new Error('The linked repository is missing');
  return { ...link, repository: link.repository };
};

@Injectable()
export class GithubSyncRepo {
  constructor(
    private readonly db: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
  ) {}

  async ensureInTx(
    tx: PostgresTransactionContext<Contract>,
    input: { projectId: string; item: WorkItem; diagnosis: Diagnosis },
  ): Promise<void> {
    const link = await tx.orm.public.GithubServiceLink.where({
      projectId: input.projectId,
      service: input.item.service,
    })
      .include('repository')
      .first();
    if (link === null) return;
    const repo = link.repository;
    if (repo === null) throw new Error('Related row is missing');
    if (!repo.autoIssues || (!repo.private && !repo.publicConfirmed)) return;
    const marker = issueMarker(input.projectId, input.item.id);
    await tx.orm.public.GithubIssueLink.createAndCount(
      [
        {
          projectId: input.projectId,
          workItemId: input.item.id,
          repositoryId: repo.id,
          incidentId: input.diagnosis.incidentId,
          marker,
          state: repo.accessible ? 'pending' : 'blocked',
          issueTitle: issueTitle(input.item),
          issueBody: issueBody({ ...input, marker }),
          updatedAt: new Date(),
        },
      ],
      { onConflict: 'skip' },
    );
  }

  async updateSettings(input: {
    accountId: string;
    projectId: string;
    service: string;
    autoIssues: boolean;
    confirmPublic: boolean;
    authorize: (tx: PostgresTransactionContext<Contract>) => Promise<boolean>;
  }): Promise<void> {
    try {
      await inAuditTransaction(this.db, async (tx) => {
        if (!(await input.authorize(tx)))
          throw new ForbiddenException('Project access is no longer valid');
        const link = await tx.orm.public.GithubServiceLink.where({
          projectId: input.projectId,
          service: input.service,
        })
          .include('repository')
          .first();
        if (link === null) throw new ForbiddenException('The repository is not available');
        const repo = link.repository;
        if (repo === null) throw new Error('Related row is missing');
        if (!repo.accessible) throw new ForbiddenException('The repository is not available');
        if (input.autoIssues && !repo.private && !input.confirmPublic)
          throw new ForbiddenException('Public repository issue creation needs confirmation');
        const publicConfirmed = repo.private ? false : repo.publicConfirmed || input.confirmPublic;
        const required = await tx.orm.public.GithubRepository.where({ id: repo.id }).updateFirst({
          autoIssues: input.autoIssues,
          publicConfirmed,
        });
        if (required === null) throw new Error('The repository is missing');
        if (input.autoIssues)
          await tx.orm.public.GithubIssueLink.where({
            repositoryId: repo.id,
            state: 'blocked',
          }).updateAndCount({ state: 'pending', creationLeaseUntil: null });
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
      if (
        typeof error === 'object' &&
        error !== null &&
        'sqlState' in error &&
        error.sqlState === '23505'
      )
        throw new ConflictException('Repository settings changed concurrently');
      throw error;
    }
  }

  async claimCreation(now = new Date()) {
    const candidate = await this.db.orm.public.GithubIssueLink.where((m) =>
      or(m.state.eq('pending'), m.state.eq('creating')),
    )
      .where({ issueNumber: null })
      .where((m) => or(m.creationLeaseUntil.isNull(), m.creationLeaseUntil.lt(now)))
      .orderBy((m) => m.createdAt.asc())
      .first();
    if (candidate === null) return undefined;
    const claimed = await this.db.orm.public.GithubIssueLink.where({ id: candidate.id })
      .where((m) => or(m.state.eq('pending'), m.state.eq('creating')))
      .where({ issueNumber: null })
      .where((m) => or(m.creationLeaseUntil.isNull(), m.creationLeaseUntil.lt(now)))
      .updateAndCount((m, { fns }) => ({
        state: 'creating',
        creationLeaseUntil: lease(2),
        creationAttempts: fns.raw`${m.creationAttempts} + 1`.returns('pg/int4@1'),
      }));
    if (claimed !== 1) return undefined;
    return claimedWithRepository(
      await this.db.orm.public.GithubIssueLink.where({ id: candidate.id })
        .include('repository')
        .first(),
    );
  }

  async completeCreation(id: string, issue: { number: number; url: string }) {
    const required = await this.db.orm.public.GithubIssueLink.where({ id }).updateFirst({
      issueNumber: issue.number,
      issueUrl: issue.url,
      state: 'open',
      creationLeaseUntil: null,
    });
    if (required === null) throw new Error('The issue link is missing');
  }

  async releaseCreation(id: string) {
    const required = await this.db.orm.public.GithubIssueLink.where({ id }).updateFirst({
      state: 'pending',
      creationLeaseUntil: null,
    });
    if (required === null) throw new Error('The issue link is missing');
  }

  async blockCreation(id: string) {
    const required = await this.db.orm.public.GithubIssueLink.where({ id }).updateFirst({
      state: 'blocked',
      creationLeaseUntil: null,
    });
    if (required === null) throw new Error('The issue link is missing');
  }

  async setDesiredState(projectId: string, incidentId: string, state: 'open' | 'closed') {
    await this.db.orm.public.GithubIssueLink.where({ projectId, incidentId }).updateAndCount({
      desiredState: state,
    });
  }

  async claimState(now = new Date()) {
    const candidate = await this.db.orm.public.GithubIssueLink.where((m) =>
      or(m.desiredState.eq('open'), m.desiredState.eq('closed')),
    )
      .where((m) => m.issueNumber.isNotNull())
      .where((m) => or(m.creationLeaseUntil.isNull(), m.creationLeaseUntil.lt(now)))
      .orderBy((m) => m.updatedAt.asc())
      .first();
    if (candidate === null) return undefined;
    const claimed = await this.db.orm.public.GithubIssueLink.where({ id: candidate.id })
      .where((m) => or(m.desiredState.eq('open'), m.desiredState.eq('closed')))
      .where((m) => m.issueNumber.isNotNull())
      .where((m) => or(m.creationLeaseUntil.isNull(), m.creationLeaseUntil.lt(now)))
      .updateAndCount({ creationLeaseUntil: lease(2) });
    if (claimed !== 1) return undefined;
    return claimedWithRepository(
      await this.db.orm.public.GithubIssueLink.where({ id: candidate.id })
        .include('repository')
        .first(),
    );
  }

  async releaseState(id: string) {
    const required = await this.db.orm.public.GithubIssueLink.where({ id }).updateFirst({
      creationLeaseUntil: null,
    });
    if (required === null) throw new Error('The issue link is missing');
  }

  async completeState(id: string, state: 'open' | 'closed') {
    const required = await this.db.orm.public.GithubIssueLink.where({ id }).updateFirst({
      state,
      desiredState: null,
      creationLeaseUntil: null,
    });
    if (required === null) throw new Error('The issue link is missing');
  }

  async recordPrInTx(
    tx: PostgresTransactionContext<Contract>,
    projectId: string,
    workItemId: string,
    pr: PrRef,
  ) {
    const link = await tx.orm.public.GithubIssueLink.where({ projectId, workItemId })
      .include('repository')
      .first();
    if (link === null) return;
    const repository = link.repository;
    if (repository === null) throw new Error('Related row is missing');
    if (repository.fullName.toLowerCase() !== pr.repo.toLowerCase() || !repository.accessible)
      throw new ConflictException('The pull request repository does not match the issue link');
    const marker = prMarker(projectId, workItemId, pr.number);
    if (prCommentBody({ marker, ...pr }) === undefined)
      throw new ConflictException('The pull request URL is invalid');
    if (link.prNumber !== null && link.prNumber !== pr.number)
      throw new ConflictException('A different pull request is already linked');
    const required = await tx.orm.public.GithubIssueLink.where({ id: link.id }).updateFirst({
      prNumber: pr.number,
      prUrl: pr.url,
      prCommentLeaseUntil: null,
    });
    if (required === null) throw new Error('The issue link is missing');
  }

  async claimComment(now = new Date()) {
    const candidate = await this.db.orm.public.GithubIssueLink.where((m) =>
      m.issueNumber.isNotNull(),
    )
      .where((m) => m.prNumber.isNotNull())
      .where({ prCommentedAt: null })
      .where((m) => m.repository.some({ accessible: true }))
      .where((m) => or(m.prCommentLeaseUntil.isNull(), m.prCommentLeaseUntil.lt(now)))
      .orderBy((m) => m.updatedAt.asc())
      .first();
    if (candidate === null) return undefined;
    const claimed = await this.db.orm.public.GithubIssueLink.where({ id: candidate.id })
      .where((m) => m.issueNumber.isNotNull())
      .where((m) => m.prNumber.isNotNull())
      .where({ prCommentedAt: null })
      .where((m) => or(m.prCommentLeaseUntil.isNull(), m.prCommentLeaseUntil.lt(now)))
      .updateAndCount({ prCommentLeaseUntil: lease(2) });
    if (claimed !== 1) return undefined;
    return claimedWithRepository(
      await this.db.orm.public.GithubIssueLink.where({ id: candidate.id })
        .include('repository')
        .first(),
    );
  }

  async completeComment(id: string) {
    const required = await this.db.orm.public.GithubIssueLink.where({ id }).updateFirst({
      prCommentedAt: new Date(),
      prCommentLeaseUntil: null,
    });
    if (required === null) throw new Error('The issue link is missing');
  }

  async releaseComment(id: string) {
    const required = await this.db.orm.public.GithubIssueLink.where({ id }).updateFirst({
      prCommentLeaseUntil: null,
    });
    if (required === null) throw new Error('The issue link is missing');
  }
}
