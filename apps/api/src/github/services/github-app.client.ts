import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectHttpClient, type HttpClient } from '@nestjs/http-client';
import { createAppAuth } from '@graveshift/fixer';
import { z } from 'zod';

import type { RootEnv } from '../../config/env.schema';

export interface GithubSyncClient {
  findIssueByMarker(
    repo: string,
    installationId: number,
    marker: string,
  ): Promise<{ number: number; url: string } | undefined>;
  findCommentByMarker(
    repo: string,
    installationId: number,
    issueNumber: number,
    marker: string,
  ): Promise<boolean>;
  createIssue(
    repo: string,
    installationId: number,
    title: string,
    body: string,
  ): Promise<{
    number: number;
    url: string;
  }>;
  updateIssue(
    repo: string,
    installationId: number,
    number: number,
    state: 'open' | 'closed',
  ): Promise<void>;
  createComment(repo: string, installationId: number, number: number, body: string): Promise<void>;
}

const IssueResponse = z.object({
  number: z.number().int().positive(),
  html_url: z.url(),
});
const StateResponse = z.object({ state: z.enum(['open', 'closed']) });
const CommentResponse = z.object({ id: z.number().int().positive() });
const SearchResponse = z.object({
  items: z.array(IssueResponse.extend({ body: z.string().nullable().optional() })),
});
const CommentsResponse = z.array(z.object({ body: z.string().nullable().optional() }));
const repoParts = (repo: string) => {
  const parts = repo.split('/');
  if (
    parts.length !== 2 ||
    !parts[0] ||
    !parts[1] ||
    ['.', '..'].includes(parts[0] ?? '') ||
    ['.', '..'].includes(parts[1] ?? '')
  )
    throw new BadGatewayException('GitHub repository is invalid');
  return { owner: parts[0], repo: parts[1] };
};

@Injectable()
export class GithubAppClient implements GithubSyncClient {
  constructor(
    @InjectHttpClient('github-api') private readonly http: HttpClient,
    private readonly config: ConfigService<RootEnv, true>,
  ) {}

  private async token(repo: string, installationId: number): Promise<string> {
    const appId = this.config.getOrThrow('GRAVESHIFT_GITHUB_APP_ID', { infer: true });
    const privateKeyPem = this.config.getOrThrow('GRAVESHIFT_GITHUB_PRIVATE_KEY', {
      infer: true,
    });
    if (!Number.isSafeInteger(installationId) || installationId < 1)
      throw new BadGatewayException('GitHub installation is invalid');
    try {
      return await createAppAuth({
        appId,
        privateKeyPem,
        installations: { [repo]: installationId },
      }).installationToken(repo);
    } catch {
      throw new ServiceUnavailableException('GitHub App authorization is unavailable');
    }
  }

  async findIssueByMarker(repo: string, installationId: number, marker: string) {
    const token = await this.token(repo, installationId);
    try {
      const response = await this.http.get<unknown>('/search/issues', {
        query: { q: `repo:${repo} in:body "${marker}"`, per_page: 10 },
        headers: { authorization: `Bearer ${token}` },
        responseType: 'json',
        signal: AbortSignal.timeout(30_000),
      });
      const parsed = SearchResponse.parse(response.data);
      const found = parsed.items.find((item) => item.body?.includes(marker) === true);
      return found === undefined ? undefined : { number: found.number, url: found.html_url };
    } catch {
      throw new BadGatewayException('GitHub issue lookup failed');
    }
  }

  async findCommentByMarker(
    repo: string,
    installationId: number,
    issueNumber: number,
    marker: string,
  ): Promise<boolean> {
    const parts = repoParts(repo);
    const token = await this.token(repo, installationId);
    try {
      const found = await this.findCommentPage(parts, token, issueNumber, marker, 1);
      return found;
    } catch {
      throw new BadGatewayException('GitHub comment lookup failed');
    }
  }

  private async findCommentPage(
    parts: { owner: string; repo: string },
    token: string,
    issueNumber: number,
    marker: string,
    page: number,
  ): Promise<boolean> {
    const response = await this.http.get<unknown>('/repos/:owner/:repo/issues/:number/comments', {
      params: { ...parts, number: issueNumber },
      query: { per_page: 100, page },
      headers: { authorization: `Bearer ${token}` },
      responseType: 'json',
      signal: AbortSignal.timeout(30_000),
    });
    const comments = CommentsResponse.parse(response.data);
    if (comments.some((comment) => comment.body?.includes(marker) === true)) return true;
    if (comments.length < 100 || page >= 10) return false;
    return this.findCommentPage(parts, token, issueNumber, marker, page + 1);
  }

  async createIssue(repo: string, installationId: number, title: string, body: string) {
    const parts = repoParts(repo);
    const token = await this.token(repo, installationId);
    try {
      const response = await this.http.post<unknown>('/repos/:owner/:repo/issues', {
        params: parts,
        json: { title, body },
        headers: { authorization: `Bearer ${token}` },
        responseType: 'json',
        signal: AbortSignal.timeout(30_000),
      });
      const parsed = IssueResponse.parse(response.data);
      return { number: parsed.number, url: parsed.html_url };
    } catch {
      throw new BadGatewayException('GitHub issue creation failed');
    }
  }

  async updateIssue(
    repo: string,
    installationId: number,
    number: number,
    state: 'open' | 'closed',
  ): Promise<void> {
    const parts = repoParts(repo);
    const token = await this.token(repo, installationId);
    try {
      const response = await this.http.patch<unknown>('/repos/:owner/:repo/issues/:number', {
        params: { ...parts, number },
        json: { state },
        headers: { authorization: `Bearer ${token}` },
        responseType: 'json',
        signal: AbortSignal.timeout(30_000),
      });
      StateResponse.parse(response.data);
    } catch {
      throw new BadGatewayException('GitHub issue state update failed');
    }
  }

  async createComment(
    repo: string,
    installationId: number,
    number: number,
    body: string,
  ): Promise<void> {
    const parts = repoParts(repo);
    const token = await this.token(repo, installationId);
    try {
      const response = await this.http.post<unknown>(
        '/repos/:owner/:repo/issues/:number/comments',
        {
          params: { ...parts, number },
          json: { body },
          headers: { authorization: `Bearer ${token}` },
          responseType: 'json',
          signal: AbortSignal.timeout(30_000),
        },
      );
      CommentResponse.parse(response.data);
    } catch {
      throw new BadGatewayException('GitHub issue comment failed');
    }
  }
}
