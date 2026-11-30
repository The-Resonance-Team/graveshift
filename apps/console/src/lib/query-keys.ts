export const sessionKey = ['session'] as const;
export const organizationsKey = (accountId: string) =>
  ['account', accountId, 'organizations'] as const;
export const projectsKey = (accountId: string, orgId: string) =>
  ['account', accountId, 'organizations', orgId, 'projects'] as const;
export const repositoriesKey = (projectId: string) =>
  ['account', 'projects', projectId, 'github-repositories'] as const;
