import type { z } from 'zod';

import type { githubRepositoryLinkSchema, organizationSchema, projectSchema } from './api-schemas';

export type Organization = z.infer<typeof organizationSchema>;
export type Project = z.infer<typeof projectSchema>;
export type GithubRepositoryLink = z.infer<typeof githubRepositoryLinkSchema>;
export type GithubRepositoryList = GithubRepositoryLink[];
