import type { AuditDraft } from '@graveshift/core';
import { RecordedHauntingSchema, type RecordedHaunting } from '@graveshift/core/recorded';
import { SharedPolicyContextSchema } from '@graveshift/core/policy-context';
import { CreatedWorkResultSchema } from '@graveshift/work';
import { z } from 'zod';

import { BootConfigSchema } from '../boot-config';
import type { PrivateApi } from './transport';
import { createWorkClient } from './work';

interface ContextRef {
  projectId: string;
  service: string;
  diagnosisRef?: string;
  incidentId?: string;
}

export const GithubRepositorySchema = z
  .object({
    id: z.string().min(1),
    githubId: z.string().regex(/^[1-9][0-9]*$/),
    installationId: z.string().regex(/^[1-9][0-9]{0,14}$/),
    fullName: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    private: z.boolean(),
    accessible: z.boolean(),
    autoIssues: z.boolean(),
    publicConfirmed: z.boolean(),
  })
  .strict();

interface HauntingWrite {
  projectId: string;
  eventId: string;
  environment?: string | undefined;
  view: RecordedHaunting;
}

/** Named operations over the private API; callers own ordering and policy checks. */
export function createDaemonApi(transport: PrivateApi) {
  return {
    config: () => transport.get('/internal/config', BootConfigSchema),
    hauntings: {
      list: (projectId: string) =>
        transport.post('/internal/hauntings/list', { projectId }, z.array(RecordedHauntingSchema)),
      get: (projectId: string, id: string) =>
        transport.post('/internal/hauntings/get', { projectId, id }, RecordedHauntingSchema),
      active: (projectId: string, service: string) =>
        transport.post(
          '/internal/hauntings/active',
          { projectId, service },
          RecordedHauntingSchema.nullable(),
        ),
      getContext: (ref: ContextRef) =>
        transport.post('/internal/hauntings/context', ref, RecordedHauntingSchema),
      record: (input: HauntingWrite) =>
        transport.post('/internal/hauntings', input, RecordedHauntingSchema),
    },
    policyContext: (ref: ContextRef) =>
      transport.post('/internal/context', ref, SharedPolicyContextSchema),
    github: {
      forService: (projectId: string, service: string) =>
        transport.post(
          '/internal/github/repository',
          { projectId, service },
          GithubRepositorySchema.nullable(),
        ),
    },
    appendAudit: (projectId: string, draft: AuditDraft) =>
      transport.post(
        '/internal/audit',
        { projectId, draft },
        z.object({ key: z.string().min(1) }).strict(),
      ),
    workFromHaunting: (projectId: string, eventId: string, incidentId: string) =>
      transport.post(
        '/internal/work-items/from-haunting',
        { projectId, eventId, incidentId },
        CreatedWorkResultSchema,
      ),
    work: createWorkClient(transport),
  };
}

export type DaemonApi = ReturnType<typeof createDaemonApi>;
