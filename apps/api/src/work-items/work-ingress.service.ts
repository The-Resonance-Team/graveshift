import { WorkError, type CreatedWorkResult, type FromHaunting } from '@graveshift/work';
import { Inject, Injectable } from '@nestjs/common';

import { bootConfig, type RootBootConfig } from '../config/boot.config';
import { HauntingRepo } from '../hauntings/haunting.repo';
import { ProjectGrant } from '../internal/project-grant';
import { workFromHaunting } from './work-haunting.mapper';
import { WorkItemRepo } from './work-item.repo';
import { GithubSyncService } from '../github/services/github-sync.service';

@Injectable()
export class WorkIngressService {
  constructor(
    private readonly hauntings: HauntingRepo,
    private readonly work: WorkItemRepo,
    private readonly grant: ProjectGrant,
    @Inject(bootConfig.KEY) private readonly config: Pick<RootBootConfig, 'agents'>,
    private readonly github: GithubSyncService,
  ) {}

  async fromHaunting(input: FromHaunting): Promise<CreatedWorkResult> {
    try {
      await this.grant.assert(input.projectId);
    } catch {
      throw new WorkError('PROJECT_FORBIDDEN', 'This project is not granted to this integration');
    }
    const existing = await this.work.findByHaunting(input.projectId, input.incidentId);
    if (existing !== undefined) {
      this.github.kick();
      return { item: existing, created: false };
    }
    const view = await this.hauntings.get(input.projectId, input.incidentId);
    if (view === undefined)
      throw new WorkError('HAUNTING_NOT_FOUND', 'This Haunting does not exist');
    const prepared = workFromHaunting(input.projectId, view, this.config.agents);
    const created = await this.work.createFromHaunting(input, prepared, (tx) =>
      this.github.ensureInTx(tx, { projectId: input.projectId, ...prepared }),
    );
    this.github.kick();
    return created;
  }
}
