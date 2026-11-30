import { Module } from '@nestjs/common';
import { HttpClientModule } from '@nestjs/http-client';

import { GithubController } from './controllers/github.controller';
import { GithubConnectController } from './controllers/github-connect.controller';
import { GithubRepo } from './github.repo';
import { GithubService } from './services/github.service';
import { GithubOauth } from './github-oauth';
import { GithubConnectService } from './services/github-connect.service';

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
  controllers: [GithubController, GithubConnectController],
  providers: [GithubRepo, GithubService, GithubOauth, GithubConnectService],
})
export class GithubModule {}
