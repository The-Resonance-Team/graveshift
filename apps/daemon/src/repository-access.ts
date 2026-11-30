import type { Policy } from '@graveshift/policy';

export function projectRepository(policy: Policy, projectId: string, service: string) {
  const repos = policy.github.repos.filter(
    (repo) => repo.projectIds?.includes(projectId) === true && repo.services.includes(service),
  );
  return repos.length === 1 ? repos[0] : undefined;
}
