import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { AUDIT_SINK, type AuditSink } from '../audit/audit.sink';
import { inAuditTransaction } from '../audit/audit.transaction';
import { PrismaService } from '../infra/prisma.service';
import type { GithubWebhookPayloadDto } from './dto/github-webhook.dto';

const each = async <Row>(
  rows: readonly Row[],
  task: (row: Row) => Promise<void>,
  index = 0,
): Promise<void> => {
  const row = rows[index];
  if (row === undefined) return;
  await task(row);
  return each(rows, task, index + 1);
};

export interface GithubWebhookInput {
  deliveryId: string;
  event: string;
  action?: string | undefined;
  payloadHash: string;
  payload: GithubWebhookPayloadDto;
}

@Injectable()
export class GithubWebhookRepo {
  constructor(
    private readonly db: PrismaService,
    @Inject(AUDIT_SINK) private readonly audit: AuditSink,
  ) {}

  async accept(input: GithubWebhookInput): Promise<{ duplicate: boolean }> {
    return inAuditTransaction(this.db, async (tx) => {
      const inserted = await tx.githubWebhookDelivery.createMany({
        data: {
          deliveryId: input.deliveryId,
          event: input.event,
          action: input.action ?? null,
          payloadHash: input.payloadHash,
        },
        skipDuplicates: true,
      });
      if (inserted.count === 0) {
        const prior = await tx.githubWebhookDelivery.findUnique({
          where: { deliveryId: input.deliveryId },
          select: { payloadHash: true },
        });
        if (prior?.payloadHash !== input.payloadHash)
          throw new ConflictException('GitHub delivery id was reused with another payload');
        return { duplicate: true };
      }
      await this.apply(tx, input);
      return { duplicate: false };
    });
  }

  private async apply(tx: Prisma.TransactionClient, input: GithubWebhookInput) {
    if (input.event === 'issues') {
      const repo = input.payload.repository;
      const issue = input.payload.issue;
      if (repo === undefined || issue === undefined) return;
      const rows = await tx.githubRepository.findMany({
        where: {
          githubId: String(repo.id),
          fullName: { equals: repo.full_name, mode: 'insensitive' },
        },
        select: { id: true, projectId: true },
      });
      await each(rows, async (row) => {
        const updated = await tx.githubIssueLink.updateMany({
          where: { repositoryId: row.id, issueNumber: issue.number },
          data: { state: issue.state },
        });
        if (updated.count === 0) return;
        await this.audit.appendInTx(tx, row.projectId, {
          key: `github:webhook:${input.deliveryId}:${row.projectId}:${issue.number}`,
          actor: 'github-app',
          type: 'github.issue_state_observed',
          payload: { deliveryId: input.deliveryId, issueNumber: issue.number, state: issue.state },
        });
      });
      return;
    }
    if (input.event === 'pull_request') {
      const repo = input.payload.repository;
      const pr = input.payload.pull_request;
      if (repo === undefined || pr === undefined || !pr.merged) return;
      const rows = await tx.githubRepository.findMany({
        where: {
          githubId: String(repo.id),
          fullName: { equals: repo.full_name, mode: 'insensitive' },
        },
        select: { id: true, projectId: true },
      });
      await each(rows, async (row) => {
        const updated = await tx.githubIssueLink.updateMany({
          where: { repositoryId: row.id, prNumber: pr.number, prMergedAt: null },
          data: { prMergedAt: new Date() },
        });
        if (updated.count === 0) return;
        await this.audit.appendInTx(tx, row.projectId, {
          key: `github:webhook:${input.deliveryId}:${row.projectId}:pr:${pr.number}`,
          actor: 'github-app',
          type: 'github.pr_merge_observed',
          payload: { deliveryId: input.deliveryId, prNumber: pr.number },
        });
      });
      return;
    }
    if (input.event === 'installation') {
      const installation = input.payload.installation;
      if (installation === undefined || !['suspend', 'deleted'].includes(input.action ?? ''))
        return;
      const rows = await tx.githubRepository.updateMany({
        where: { installationId: String(installation.id) },
        data: { accessible: false },
      });
      if (rows.count === 0) return;
      const repositories = await tx.githubRepository.findMany({
        where: { installationId: String(installation.id) },
        select: { projectId: true },
      });
      await each(repositories, async (row) => {
        await this.audit.appendInTx(tx, row.projectId, {
          key: `github:webhook:${input.deliveryId}:${row.projectId}:installation-${input.action}`,
          actor: 'github-app',
          type: 'github.repository_access_removed',
          payload: { deliveryId: input.deliveryId, installationId: String(installation.id) },
        });
      });
      return;
    }
    if (input.event === 'installation_repositories') {
      const installation = input.payload.installation;
      const removed = input.payload.repositories_removed ?? [];
      if (installation === undefined) return;
      await each(removed, async (repo) => {
        const rows = await tx.githubRepository.updateMany({
          where: { installationId: String(installation.id), githubId: String(repo.id) },
          data: { accessible: false },
        });
        if (rows.count === 0) return;
        await this.auditRemoval(tx, input.deliveryId, String(installation.id), String(repo.id));
      });
    }
  }

  private async auditRemoval(
    tx: Prisma.TransactionClient,
    deliveryId: string,
    installationId: string,
    githubId: string,
  ) {
    const rows = await tx.githubRepository.findMany({
      where: { installationId, githubId },
      select: { projectId: true },
    });
    await each(rows, async (row) => {
      await this.audit.appendInTx(tx, row.projectId, {
        key: `github:webhook:${deliveryId}:${row.projectId}:access-removed:${githubId}`,
        actor: 'github-app',
        type: 'github.repository_access_removed',
        payload: { deliveryId, installationId, githubId },
      });
    });
  }
}
