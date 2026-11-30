import { createHash, randomBytes } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { addMinutes } from 'date-fns';

import type { RootEnv } from '../../config/env.schema';
import { IDENTITY_REPO, type IdentityRepo } from '../../identity/identity.types';
import { GITHUB_OAUTH_ISSUER, type GithubCallbackDto, type GithubConnectDto } from '../github.dto';
import { GithubOauth } from '../github-oauth';
import { GithubRepo } from '../github.repo';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class GithubConnectService {
  constructor(
    private readonly repo: GithubRepo,
    private readonly oauth: GithubOauth,
    @Inject(IDENTITY_REPO) private readonly identity: IdentityRepo,
    private readonly config: ConfigService<RootEnv, true>,
  ) {}

  async start(accountId: string, input: GithubConnectDto): Promise<{ authorizationUrl: string }> {
    const clientId = this.config.get('GRAVESHIFT_GITHUB_CLIENT_ID', { infer: true });
    const secret = this.config.get('GRAVESHIFT_GITHUB_CLIENT_SECRET', { infer: true });
    const callback = this.config.get('GRAVESHIFT_GITHUB_CALLBACK_URL', { infer: true });
    if (!clientId || !secret || !callback)
      throw new ServiceUnavailableException('GitHub authorization is not configured');
    await this.assertMember(accountId, input.projectId);
    if (input.fullName.split('/').some((part) => part === '.' || part === '..'))
      throw new ForbiddenException('GitHub repository is invalid');
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    await this.repo.saveState({
      stateHash: digest(state),
      accountId,
      projectId: input.projectId,
      installationId: input.installationId,
      fullName: input.fullName,
      service: input.service,
      verifier,
      expiresAt: addMinutes(new Date(), 10),
    });
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', callback);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set(
      'code_challenge',
      createHash('sha256').update(verifier).digest('base64url'),
    );
    return { authorizationUrl: url.toString() };
  }

  async listRepositories(accountId: string, projectId: string) {
    await this.assertMember(accountId, projectId);
    return this.repo.listForProject(projectId);
  }

  async finish(input: GithubCallbackDto): Promise<{ connected: true }> {
    if (input.iss !== undefined && input.iss !== GITHUB_OAUTH_ISSUER)
      throw new ForbiddenException('GitHub authorization issuer is invalid');
    const state = await this.repo.consumeState(digest(input.state), new Date());
    if (!state) throw new ForbiddenException('GitHub authorization expired or was already used');
    await this.assertMember(state.accountId, state.projectId);
    const verified = await this.oauth.verify(
      input.code,
      state.verifier,
      state.installationId,
      state.fullName,
    );
    if (
      verified.installationId !== state.installationId ||
      verified.fullName.toLowerCase() !== state.fullName.toLowerCase()
    )
      throw new ForbiddenException('GitHub repository does not match the authorization');
    await this.repo.link(state, verified, (tx) =>
      this.identity.lockMemberProject(tx, state.accountId, state.projectId),
    );
    return { connected: true };
  }

  private async assertMember(accountId: string, projectId: string): Promise<void> {
    const project = await this.identity.findProject(projectId);
    if (!project || !(await this.identity.hasMembership(accountId, project.orgId)))
      throw new ForbiddenException('The Project is not available to this Account');
  }
}
