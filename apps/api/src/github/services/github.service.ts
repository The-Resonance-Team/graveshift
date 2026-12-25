import { Injectable } from '@nestjs/common';

import { ProjectGrant } from '../../internal/project-grant';
import type { GithubRepositoryDto } from '../github.dto';
import { GithubRepo } from '../github.repo';

@Injectable()
export class GithubService {
  constructor(
    private readonly repo: GithubRepo,
    private readonly grant: ProjectGrant,
  ) {}

  async forService(input: GithubRepositoryDto) {
    await this.grant.assert(input.projectId);
    return (await this.repo.forService(input.projectId, input.service)) ?? null;
  }
}
