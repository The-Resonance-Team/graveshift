import type { RepoPolicy } from '@graveshift/fixer';
import type { Policy } from '@graveshift/policy';

import type { DaemonApi } from './api/client';

export type ResolveRepository = (
  projectId: string,
  service: string,
) => Promise<ResolvedRepository | undefined>;

export interface ResolvedRepository {
  policy: RepoPolicy;
  installationId?: number;
}

export function projectRepositories(policy: Policy, projectId: string, service: string) {
  return policy.github.repos.filter(
    (repo) => repo.projectIds?.includes(projectId) === true && repo.services.includes(service),
  );
}

export function projectRepository(policy: Policy, projectId: string, service: string) {
  const repos = projectRepositories(policy, projectId, service);
  return repos.length === 1 ? repos[0] : undefined;
}

export function repositoryClient(
  api: Pick<DaemonApi, 'github'>,
  policy: Policy,
): ResolveRepository {
  return (projectId, service) => resolveRepository(api, policy, projectId, service);
}

/** A stored Project link is a grant; an explicit static Project grant remains a fallback. */
export async function resolveRepository(
  api: Pick<DaemonApi, 'github'>,
  policy: Policy,
  projectId: string,
  service: string,
): Promise<ResolvedRepository | undefined> {
  const linked = await api.github.forService(projectId, service);
  const explicit = projectRepositories(policy, projectId, service);
  if (explicit.length > 1) return undefined;
  if (linked === null) return explicit[0] === undefined ? undefined : { policy: explicit[0] };
  if (!linked.accessible) return undefined;
  if (explicit[0] !== undefined && explicit[0].repo.toLowerCase() !== linked.fullName.toLowerCase())
    return undefined;
  const configured = policy.github.repos.filter(
    (repo) => repo.repo.toLowerCase() === linked.fullName.toLowerCase(),
  );
  if (configured.length !== 1 || !configured[0]?.services.includes(service)) return undefined;
  const installationId = Number(linked.installationId);
  if (!Number.isSafeInteger(installationId) || installationId < 1) return undefined;
  return { policy: configured[0], installationId };
}
