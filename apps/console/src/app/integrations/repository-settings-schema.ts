// Mirrors apps/api/src/github/github.dto.ts GithubIssueSettingsDto.
import { z } from 'zod';

export function repositorySettingsSchema(isPrivate: boolean) {
  return z
    .object({ autoIssues: z.boolean(), confirmPublic: z.boolean() })
    .superRefine((values, context) => {
      if (values.autoIssues && !isPrivate && !values.confirmPublic) {
        context.addIssue({
          code: 'custom',
          path: ['confirmPublic'],
          message: 'Confirm public issue creation before enabling it.',
        });
      }
    });
}

export type RepositorySettingsValues = z.infer<ReturnType<typeof repositorySettingsSchema>>;
