import { createHash } from 'node:crypto';

import { z } from 'zod';

export const PositiveId = z.number().int().positive();
export const Repository = z
  .string()
  .max(200)
  .regex(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/)
  .refine((value) => value.split('/').every((part) => part !== '.' && part !== '..'));
export const CiRepositorySchema = z
  .object({
    installationId: PositiveId,
    repositoryId: PositiveId,
    repository: Repository,
  })
  .strict();
export const CiJobSchema = CiRepositorySchema.extend({
  deliveryId: z.string().regex(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/),
  jobKey: z.string().regex(/^[a-f0-9]{64}$/),
  pullNumber: PositiveId,
  headSha: z.string().regex(/^[a-f0-9]{40}$/),
}).strict();

export type CiRepository = z.infer<typeof CiRepositorySchema>;
export type CiJob = z.infer<typeof CiJobSchema>;

export function ciJobKey(
  job: Pick<CiJob, 'installationId' | 'repositoryId' | 'pullNumber' | 'headSha'>,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        'graveshift-ci-v1',
        job.installationId,
        job.repositoryId,
        job.pullNumber,
        job.headSha,
      ]),
    )
    .digest('hex');
}
