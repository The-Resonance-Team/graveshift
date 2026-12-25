import { useQuery } from '@tanstack/react-query';

import { listOrganizations, listProjects } from './api';
import { ApiClientError } from './api-client';
import { organizationsKey } from './query-keys';
import { useSession } from './use-session';

export interface WorkspaceData {
  organizations: Awaited<ReturnType<typeof listOrganizations>>;
  projects: Awaited<ReturnType<typeof listProjects>>;
}

export function useConsoleProjects() {
  const session = useSession();
  const account = session.data?.account;
  const accountId = account?.id ?? '';
  const canLoad = account !== undefined && !account.mustChangePassword;
  const workspace = useQuery<WorkspaceData>({
    queryKey: organizationsKey(accountId),
    queryFn: async () => {
      try {
        const organizations = await listOrganizations();
        const lists = await Promise.all(organizations.map((item) => listProjects(item.id)));
        return { organizations, projects: lists.flat() };
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 403) {
          return { organizations: [], projects: [] };
        }
        throw error;
      }
    },
    enabled: canLoad,
    initialData: { organizations: [], projects: [] },
    initialDataUpdatedAt: 0,
  });
  return {
    organizations: workspace.data.organizations,
    projects: workspace.data.projects,
    isLoading:
      session.isPending ||
      (canLoad && workspace.isFetching && workspace.data.organizations.length === 0),
    error: workspace.error,
    reload: () => void workspace.refetch(),
  };
}
