import { api } from './api-client';
import type { AccountProfile } from './account-schema';
import type {
  ChangePasswordInput,
  CreateOrganizationInput,
  CreateProjectInput,
  GithubConnectInput,
  GithubIssueSettingsInput,
  LoginInput,
  RegisterInput,
} from './api-types';
import type {
  GithubRepositoryLink,
  GithubRepositoryList,
  Organization,
  Project,
} from './console-types';

export async function signIn(input: LoginInput) {
  const { data } = await api.post<{ account: AccountProfile }>('/auth/login', input);
  return data;
}

export async function register(input: RegisterInput) {
  const { data } = await api.post<{ account: AccountProfile }>('/auth/register', input);
  return data;
}

export async function signOut() {
  const { data } = await api.post<{ signedOut: true }>('/auth/logout');
  return data;
}

export async function getSession() {
  const { data } = await api.get<{ account: AccountProfile }>('/session');
  return data;
}

export async function changePassword(input: ChangePasswordInput) {
  const { data } = await api.post<null>('/account/change-password', input);
  return data;
}

export async function onboardOrganization(input: CreateOrganizationInput) {
  const { data } = await api.post<{ account: AccountProfile }>('/onboarding/org', input);
  return data;
}

export async function createOrganization(input: CreateOrganizationInput) {
  const { data } = await api.post<Organization>('/organizations', input);
  return data;
}

export async function listOrganizations() {
  const { data } = await api.get<Organization[]>('/organizations');
  return data;
}

export async function listProjects(orgId: string) {
  const { data } = await api.get<Project[]>(`/organizations/${encodeURIComponent(orgId)}/projects`);
  return data;
}

export async function createProject(orgId: string, input: CreateProjectInput) {
  const { data } = await api.post<Project>(
    `/organizations/${encodeURIComponent(orgId)}/projects`,
    input,
  );
  return data;
}

export async function startGithubConnect(input: GithubConnectInput) {
  const { data } = await api.post<{ authorizationUrl: string }>('/github/connect', input);
  return data;
}

export async function listGithubRepositories(projectId: string) {
  const { data } = await api.get<GithubRepositoryList>('/github/repositories', {
    params: { projectId },
  });
  return data;
}

export async function updateGithubIssueSettings(input: GithubIssueSettingsInput) {
  const { data } = await api.post<{ updated: true }>('/github/issue-settings', input);
  return data;
}

export type { GithubRepositoryLink };
