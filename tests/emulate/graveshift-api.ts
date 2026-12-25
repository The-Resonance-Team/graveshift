import {
  AuditDraftSchema,
  EventEnvelopeSchema,
  type AuditDraft,
  type EventEnvelope,
} from '@graveshift/core';
import { RecordedHauntingSchema } from '@graveshift/core/recorded';
import { SharedPolicyContextSchema } from '@graveshift/core/policy-context';
import { defineEmulator } from 'emulate';
import { z } from 'zod';

import { BootConfigSchema } from '../../apps/daemon/src/boot-config';
import { agent, context, envelope, policy } from '../../apps/daemon/src/flow-fixtures';
import { RuntimeClaimSchema, RuntimeCompletionSchema } from '../../packages/actuator/src/claims';
import { setupWork, workSeed } from './work';

type RuntimeClaim = z.infer<typeof RuntimeClaimSchema>;
type RuntimeCompletion = z.infer<typeof RuntimeCompletionSchema>;

export const PROJECT = '123';
export const emulatePolicy = {
  ...policy,
  github: { repos: policy.github.repos.map((repo) => ({ ...repo, projectIds: [PROJECT] })) },
};
export const INTERNAL_TOKEN = 'graveshift-emulate-internal-token-000000';
export const EVENT_TOKEN = 'graveshift-emulate-event-key-000000';

export function apiSeed() {
  const faults: Record<string, { status: number; body: unknown }> = {};
  const audits: AuditDraft[] = [];
  const events: EventEnvelope[] = [];
  const claims: RuntimeClaim[] = [];
  const completions: RuntimeCompletion[] = [];
  const boot = BootConfigSchema.parse({
    projectIds: [PROJECT],
    agents: [agent()],
    policy: emulatePolicy,
    natsStream: 'GRAVESHIFT_EVENTS',
    gateway: {
      globalDailyBudgetUsd: 10,
      maxRetries: 0,
      timeoutMs: 1000,
      priceTableUsdPer1M: { 'recorded-model': { in: 1, out: 2 } },
    },
  });
  const facts = context();
  const view = RecordedHauntingSchema.parse({
    incident: facts.incident,
    category: facts.category,
    deploymentId: facts.deploymentId,
    severity: 'critical',
    detections: [
      {
        id: 'signal-1',
        projectId: PROJECT,
        eventId: envelope.id,
        traceId: envelope.traceId,
        rule: 'runtime.oom',
        service: 'checkout',
        severity: 'critical',
        fingerprint: envelope.fingerprint,
        message: 'Out of memory',
        observedAt: envelope.observedAt,
      },
    ],
  });
  return {
    token: INTERNAL_TOKEN,
    eventToken: EVENT_TOKEN,
    hauntings: [view],
    facts: SharedPolicyContextSchema.parse(facts.policy),
    faults,
    audits,
    events,
    boot,
    claims,
    completions,
    ...workSeed(),
  };
}

const ScopeSchema = z.object({ projectId: z.string(), id: z.string() }).strict();
const WriteSchema = z
  .object({
    projectId: z.string(),
    eventId: z.string(),
    view: RecordedHauntingSchema,
    environment: z.string().optional(),
  })
  .strict();
const ContextSchema = z
  .object({
    projectId: z.string(),
    service: z.string(),
    diagnosisRef: z.string().optional(),
    incidentId: z.string().optional(),
  })
  .strict();

export const apiEmulator = defineEmulator({
  name: 'graveshift-api',
  state: apiSeed,
  setup(runtime) {
    const { app, state } = runtime;
    app.use(async (request, next) => {
      const token = request.req.path === '/api/events' ? state.eventToken : state.token;
      if (request.req.header('authorization') !== `Bearer ${token}`) {
        return request.json({ message: 'Invalid internal credential' }, 401);
      }
      const fault = state.faults[request.req.path];
      if (fault) return request.json(fault.body, fault.status);
      await next();
    });
    setupWork(runtime);
    app.get('/internal/config', (request) => request.json(state.boot));
    app.post('/internal/hauntings/list', async (request) => {
      const ref = z
        .object({ projectId: z.string() })
        .strict()
        .parse(await request.req.json());
      if (ref.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      return request.json(state.hauntings);
    });
    app.post('/internal/hauntings/active', async (request) => {
      const ref = z
        .object({ projectId: z.string(), service: z.string() })
        .strict()
        .parse(await request.req.json());
      if (ref.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      return request.json(
        state.hauntings.find(
          (view) => view.incident.service === ref.service && view.incident.state !== 'resolved',
        ) ?? null,
      );
    });
    app.post('/internal/hauntings/get', async (request) => {
      const ref = ScopeSchema.parse(await request.req.json());
      if (ref.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      const view = state.hauntings.find((entry) => entry.incident.id === ref.id);
      return view ? request.json(view) : request.json({ message: 'Haunting not found' }, 404);
    });
    app.post('/internal/hauntings', async (request) => {
      const input = WriteSchema.parse(await request.req.json());
      if (input.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      state.hauntings = state.hauntings.filter(
        (entry) => entry.incident.id !== input.view.incident.id,
      );
      state.hauntings.push(input.view);
      return request.json(input.view);
    });
    app.post('/internal/hauntings/context', async (request) => {
      const ref = ContextSchema.parse(await request.req.json());
      if (ref.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      const view = state.hauntings.find(
        (entry) =>
          entry.incident.service === ref.service &&
          entry.incident.diagnosis?.id === ref.diagnosisRef,
      );
      return view ? request.json(view) : request.json({ message: 'Haunting not found' }, 404);
    });
    app.post('/internal/github/repository', async (request) => {
      const ref = ContextSchema.parse(await request.req.json());
      if (ref.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      return request.json(null);
    });
    app.post('/internal/context', async (request) => {
      const ref = ContextSchema.parse(await request.req.json());
      if (ref.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      return request.json(state.facts);
    });
    app.post('/internal/audit', async (request) => {
      const input = z
        .object({ projectId: z.string(), draft: AuditDraftSchema })
        .strict()
        .parse(await request.req.json());
      if (input.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      state.audits.push(input.draft);
      return request.json({ key: input.draft.key });
    });
    app.post('/api/events', async (request) => {
      const event = EventEnvelopeSchema.parse(await request.req.json());
      if (event.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      state.events.push(event);
      return request.json({ accepted: true }, 202);
    });
    app.post('/internal/actions/claim', async (request) => {
      const input = z
        .object({ projectId: z.string(), claim: RuntimeClaimSchema })
        .strict()
        .parse(await request.req.json());
      if (input.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      state.claims.push(input.claim);
      return request.json({ kind: 'claimed' });
    });
    app.post('/internal/actions/complete', async (request) => {
      const input = z
        .object({ projectId: z.string(), completion: RuntimeCompletionSchema })
        .strict()
        .parse(await request.req.json());
      if (input.projectId !== PROJECT) return request.json({ message: 'Project not granted' }, 403);
      state.completions.push(input.completion);
      return request.json({ kind: 'completed' });
    });
  },
});
