import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { listGithubRepositories, startGithubConnect, updateGithubIssueSettings } from './api';
import { repositoriesKey } from './query-keys';

export function useGithubRepositories(projectId: string) {
  return useQuery({
    queryKey: repositoriesKey(projectId),
    queryFn: () => listGithubRepositories(projectId),
    enabled: projectId !== '',
  });
}

export function useGithubConnect() {
  return useMutation({ mutationFn: startGithubConnect });
}

export function useGithubIssueSettings(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateGithubIssueSettings,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: repositoriesKey(projectId) }),
  });
}
