import type { paths } from '@graveshift/api-contract';

export type RegisterInput =
  paths['/api/register']['post']['requestBody']['content']['application/json'];
export type LoginInput =
  paths['/api/auth/login']['post']['requestBody']['content']['application/json'];
export type ChangePasswordInput =
  paths['/api/account/change-password']['post']['requestBody']['content']['application/json'];
export type CreateOrganizationInput =
  paths['/api/organizations']['post']['requestBody']['content']['application/json'];
export type CreateProjectInput =
  paths['/api/organizations/{orgId}/projects']['post']['requestBody']['content']['application/json'];
export type GithubConnectInput =
  paths['/api/github/connect']['post']['requestBody']['content']['application/json'];
export type GithubIssueSettingsInput =
  paths['/api/github/issue-settings']['post']['requestBody']['content']['application/json'];
