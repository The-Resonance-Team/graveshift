import { Module } from '@nestjs/common';
import { HttpClientModule } from '@nestjs/http-client';

import { GithubConnectController } from './controllers/github-connect.controller';
import { GithubController } from './controllers/github.controller';
import { GithubWebhookController } from './controllers/github-webhook.controller';
import { GithubRepo } from './github.repo';
import { GithubSyncRepo } from './github-sync.repo';
import { GithubWebhookRepo } from './github-webhook.repo';
import { GithubAppClient } from './services/github-app.client';
import { GithubConnectService } from './services/github-connect.service';
import { GITHUB_SYNC_CLIENT, GithubSyncService } from './services/github-sync.service';
import { GithubService } from './services/github.service';
import { GithubWebhookService } from './services/github-webhook.service';
import { GithubOauth } from './github-oauth';

@Module({
  imports: [
    HttpClientModule.register({
      name: 'github-oauth',
      baseUrl: 'https://github.com',
      timeout: 10_000,
      retry: false,
      redirect: 'error',
    }),
    HttpClientModule.register({
      name: 'github-api',
      baseUrl: 'https://api.github.com',
      timeout: 10_000,
      retry: false,
      redirect: 'error',
      headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    }),
  ],
  controllers: [GithubController, GithubConnectController, GithubWebhookController],
  providers: [
    GithubRepo,
    GithubService,
    GithubOauth,
    GithubConnectService,
    GithubSyncRepo,
    GithubWebhookRepo,
    GithubAppClient,
    { provide: GITHUB_SYNC_CLIENT, useExisting: GithubAppClient },
    GithubSyncService,
    GithubWebhookService,
  ],
  exports: [GithubSyncService],
})
export class GithubModule {}
