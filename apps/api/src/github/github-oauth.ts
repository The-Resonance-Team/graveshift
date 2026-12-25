import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectHttpClient, type HttpClient } from '@nestjs/http-client';

import type { RootEnv } from '../config/env.schema';

export interface GithubVerifiedRepo {
  githubId: string;
  installationId: string;
  fullName: string;
  private: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

@Injectable()
export class GithubOauth {
  constructor(
    @InjectHttpClient('github-oauth') private readonly oauth: HttpClient,
    @InjectHttpClient('github-api') private readonly api: HttpClient,
    private readonly config: ConfigService<RootEnv, true>,
  ) {}

  /** Exchange a one-use code and prove both the Account and App can write the repository. */
  async verify(
    code: string,
    verifier: string,
    installationId: string,
    fullName: string,
  ): Promise<GithubVerifiedRepo> {
    const clientId = this.config.get('GRAVESHIFT_GITHUB_CLIENT_ID', {
      infer: true,
    });
    const clientSecret = this.config.get('GRAVESHIFT_GITHUB_CLIENT_SECRET', {
      infer: true,
    });
    const callback = this.config.get('GRAVESHIFT_GITHUB_CALLBACK_URL', {
      infer: true,
    });
    if (!clientId || !clientSecret || !callback)
      throw new ServiceUnavailableException('GitHub authorization is not configured');
    if (
      code.length === 0 ||
      code.length > 4096 ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(verifier) ||
      !/^[1-9][0-9]{0,14}$/.test(installationId) ||
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fullName) ||
      fullName.split('/').some((part) => part === '.' || part === '..')
    )
      throw new ForbiddenException('GitHub authorization is invalid');

    const signal = AbortSignal.timeout(30_000);
    let token: string | undefined;
    let revokeGrant = false;
    let found: GithubVerifiedRepo | undefined;
    let failure: unknown;
    let failed = false;
    try {
      const response = await this.oauth.post<unknown>('/login/oauth/access_token', {
        json: {
          client_id: clientId,
          client_secret: clientSecret,
          code,
          code_verifier: verifier,
          redirect_uri: callback,
        },
        headers: { accept: 'application/json' },
        responseType: 'json',
        signal,
      });
      if (!isObject(response.data)) throw new Error('invalid GitHub token response');
      revokeGrant = Object.hasOwn(response.data, 'refresh_token');
      if (
        typeof response.data.access_token === 'string' &&
        response.data.access_token.length > 0 &&
        response.data.access_token.length <= 4096
      )
        token = response.data.access_token;
      if (
        token === undefined ||
        !/^[A-Za-z0-9_.~-]+$/.test(token) ||
        typeof response.data.token_type !== 'string' ||
        response.data.token_type.toLowerCase() !== 'bearer'
      )
        throw new Error('invalid GitHub token response');
      found = await this.findRepo({
        token,
        installationId,
        fullName,
        page: 1,
        signal,
      });
    } catch (error) {
      failed = true;
      failure = error;
    }
    if (token !== undefined) {
      try {
        // Expiring user tokens include a refresh token; revoke the grant to remove both.
        await this.api.delete(
          revokeGrant ? '/applications/:client/grant' : '/applications/:client/token',
          {
            params: { client: clientId },
            json: { access_token: token },
            headers: {
              authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
            },
            signal: AbortSignal.timeout(10_000),
          },
        );
      } catch {
        throw new BadGatewayException('GitHub user authorization could not be revoked');
      }
    }
    if (failed) {
      if (failure instanceof ForbiddenException) throw failure;
      throw new BadGatewayException('GitHub authorization could not be verified');
    }
    if (found) return found;
    throw new ForbiddenException('GitHub repository is not available to this Account');
  }

  private async findRepo(input: {
    token: string;
    installationId: string;
    fullName: string;
    page: number;
    signal: AbortSignal;
  }): Promise<GithubVerifiedRepo | undefined> {
    const result = await this.api.get<unknown>('/user/installations/:installation/repositories', {
      params: { installation: input.installationId },
      query: { per_page: 100, page: input.page },
      headers: { authorization: `Bearer ${input.token}` },
      responseType: 'json',
      signal: input.signal,
    });
    if (!isObject(result.data) || !Array.isArray(result.data.repositories))
      throw new Error('invalid GitHub repository response');
    const repos = result.data.repositories;
    for (const candidate of repos) {
      if (!isObject(candidate) || typeof candidate.full_name !== 'string')
        throw new Error('invalid GitHub repository');
      if (candidate.full_name.toLowerCase() !== input.fullName.toLowerCase()) continue;
      if (
        typeof candidate.id !== 'number' ||
        !Number.isSafeInteger(candidate.id) ||
        candidate.id < 1 ||
        typeof candidate.private !== 'boolean' ||
        !isObject(candidate.permissions) ||
        candidate.permissions.push !== true
      )
        throw new ForbiddenException('GitHub repository write access is required');
      return {
        githubId: String(candidate.id),
        installationId: input.installationId,
        fullName: candidate.full_name,
        private: candidate.private,
      };
    }
    return repos.length === 100 && input.page < 100
      ? this.findRepo({ ...input, page: input.page + 1 })
      : undefined;
  }
}
