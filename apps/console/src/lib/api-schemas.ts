import { z } from 'zod';

import { accountProfileSchema } from './account-schema';

export const loginApiResponseSchema = z.object({ access_token: z.string().min(20) });

export const organizationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  createdAt: z.iso.datetime(),
});

export const organizationListSchema = z.array(organizationSchema);

export const projectSchema = z.object({
  projectId: z.string().regex(/^[0-9]{1,20}$/),
  orgId: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  createdAt: z.iso.datetime(),
});

export const githubConnectResponseSchema = z.object({
  authorizationUrl: z.url(),
});

export const githubRepositorySchema = z.object({
  id: z.string().min(1),
  githubId: z.string().regex(/^[0-9]{1,20}$/),
  installationId: z.string().regex(/^[0-9]{1,20}$/),
  fullName: z.string().min(3),
  private: z.boolean(),
  accessible: z.boolean(),
  autoIssues: z.boolean(),
  publicConfirmed: z.boolean(),
});

export const githubRepositoryLinkSchema = z.object({
  service: z.string().min(1),
  repository: githubRepositorySchema,
});

export const githubRepositoryListSchema = z.array(githubRepositoryLinkSchema);

export const githubIssueSettingsResponseSchema = z.object({ updated: z.literal(true) });

export const emptyResponseSchema = z.null();

export { accountProfileSchema };
