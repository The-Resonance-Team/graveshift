export const sessionKey = ['session'] as const;
export const organizationsKey = (accountId: string) =>
  ['account', accountId, 'organizations'] as const;
export const repositoriesKey = (projectId: string) =>
  ['account', 'projects', projectId, 'github-repositories'] as const;
