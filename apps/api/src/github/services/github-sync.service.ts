import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../../prisma/contract.d.js';
import type { Diagnosis, WorkItem } from '@graveshift/core';

import type { RootEnv } from '../../config/env.schema';
import { IDENTITY_REPO, type IdentityRepo } from '../../identity/identity.types';
import { prCommentBody } from '../github-issue.body';
import type { GithubIssueSettingsDto } from '../github.dto';
import { GithubSyncRepo, prMarker } from '../github-sync.repo';
import type { GithubSyncClient } from './github-app.client';

export const GITHUB_SYNC_CLIENT = Symbol('GITHUB_SYNC_CLIENT');

@Injectable()
export class GithubSyncService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;

  constructor(
    private readonly repo: GithubSyncRepo,
    @Inject(GITHUB_SYNC_CLIENT) private readonly client: GithubSyncClient,
    @Inject(IDENTITY_REPO) private readonly identity: IdentityRepo,
    private readonly config: ConfigService<RootEnv, true>,
  ) {}

  onModuleInit(): void {
    if (
      !this.config.get('GRAVESHIFT_GITHUB_APP_ID') ||
      !this.config.get('GRAVESHIFT_GITHUB_PRIVATE_KEY')
    )
      return;
    this.timer = setInterval(() => this.kick(), 30_000);
    this.timer.unref();
    this.kick();
  }

  onModuleDestroy(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
  }

  ensureInTx(
    tx: PostgresTransactionContext<Contract>,
    input: { projectId: string; item: WorkItem; diagnosis: Diagnosis },
  ): Promise<void> {
    return this.repo.ensureInTx(tx, input);
  }

  recordPrInTx(
    tx: PostgresTransactionContext<Contract>,
    projectId: string,
    workItemId: string,
    pr: Parameters<GithubSyncRepo['recordPrInTx']>[3],
  ): Promise<void> {
    return this.repo.recordPrInTx(tx, projectId, workItemId, pr);
  }

  settings(accountId: string, input: GithubIssueSettingsDto): Promise<void> {
    return this.repo.updateSettings({
      accountId,
      projectId: input.projectId,
      service: input.service,
      autoIssues: input.autoIssues,
      confirmPublic: input.confirmPublic,
      authorize: (tx) => this.identity.lockMemberProject(tx, accountId, input.projectId),
    });
  }

  setDesiredState(projectId: string, incidentId: string, state: 'open' | 'closed'): Promise<void> {
    return this.repo.setDesiredState(projectId, incidentId, state);
  }

  kick(): void {
    void this.processPending().catch(() => {});
  }

  async processPending(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.processCreations(20);
      await this.processStates(20);
      await this.processComments(20);
    } finally {
      this.running = false;
    }
  }

  private async processCreations(remaining: number): Promise<void> {
    if (remaining === 0) return;
    const creation = await this.repo.claimCreation();
    if (creation === undefined || creation === null) return;
    await this.processCreation(creation);
    return this.processCreations(remaining - 1);
  }

  private async processStates(remaining: number): Promise<void> {
    if (remaining === 0) return;
    const state = await this.repo.claimState();
    if (state === undefined || state === null) return;
    await this.processState(state);
    return this.processStates(remaining - 1);
  }

  private async processComments(remaining: number): Promise<void> {
    if (remaining === 0) return;
    const comment = await this.repo.claimComment();
    if (comment === undefined || comment === null) return;
    await this.processComment(comment);
    return this.processComments(remaining - 1);
  }

  private async processCreation(
    link: NonNullable<Awaited<ReturnType<GithubSyncRepo['claimCreation']>>>,
  ) {
    try {
      const repo = link.repository;
      if (!repo.accessible || !repo.autoIssues || (!repo.private && !repo.publicConfirmed)) {
        await this.repo.blockCreation(link.id);
        return;
      }
      const existing = await this.client.findIssueByMarker(
        repo.fullName,
        Number(repo.installationId),
        link.marker,
      );
      const issue =
        existing ??
        (await this.client.createIssue(
          repo.fullName,
          Number(repo.installationId),
          link.issueTitle,
          link.issueBody,
        ));
      await this.repo.completeCreation(link.id, issue);
    } catch {
      await this.repo.releaseCreation(link.id);
    }
  }

  private async processState(link: NonNullable<Awaited<ReturnType<GithubSyncRepo['claimState']>>>) {
    try {
      const desiredState = link.desiredState;
      if (
        !link.repository.accessible ||
        link.issueNumber === null ||
        (desiredState !== 'open' && desiredState !== 'closed')
      ) {
        await this.repo.releaseState(link.id);
        return;
      }
      const state = String(desiredState) as 'open' | 'closed';
      await this.client.updateIssue(
        link.repository.fullName,
        Number(link.repository.installationId),
        link.issueNumber,
        state,
      );
      await this.repo.completeState(link.id, state);
    } catch {
      await this.repo.releaseState(link.id);
    }
  }

  private async processComment(
    link: NonNullable<Awaited<ReturnType<GithubSyncRepo['claimComment']>>>,
  ) {
    try {
      if (
        !link.repository.accessible ||
        link.issueNumber === null ||
        link.prNumber === null ||
        link.prUrl === null
      ) {
        await this.repo.releaseComment(link.id);
        return;
      }
      const marker = prMarker(link.projectId, link.workItemId, link.prNumber);
      const body = prCommentBody({
        marker,
        repo: link.repository.fullName,
        number: link.prNumber,
        url: link.prUrl,
      });
      if (body === undefined) {
        await this.repo.releaseComment(link.id);
        return;
      }
      const exists = await this.client.findCommentByMarker(
        link.repository.fullName,
        Number(link.repository.installationId),
        link.issueNumber,
        marker,
      );
      if (!exists)
        await this.client.createComment(
          link.repository.fullName,
          Number(link.repository.installationId),
          link.issueNumber,
          body,
        );
      await this.repo.completeComment(link.id);
    } catch {
      await this.repo.releaseComment(link.id);
    }
  }
}
