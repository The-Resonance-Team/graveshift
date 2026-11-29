import * as work from '@graveshift/work';
import type { WorkStateAction } from '@graveshift/work';
import type { EmulatorContext } from 'emulate';
import type { z } from 'zod';

import { claimedAttempt, item } from '../../apps/daemon/src/flow-fixtures';

const requests = {
  read: work.ReadWorkSchema,
  replay: work.ReplayWorkSchema,
  'save-triage': work.SaveTriageRequestSchema,
  claim: work.ClaimFixRequestSchema,
  'save-question': work.SaveQuestionRequestSchema,
  'apply-answer': work.ApplyAnswerRequestSchema,
  'begin-publication': work.BeginPublicationRequestSchema,
  'record-publication': work.PublicationRequestSchema,
  finish: work.FinishAttemptRequestSchema,
  heartbeat: work.HeartbeatRequestSchema,
  abandon: work.AbandonRequestSchema,
  'abort-publication': work.AbortPublicationRequestSchema,
} satisfies Record<WorkStateAction, z.ZodType>;

type Responses = {
  [Action in WorkStateAction]: z.output<(typeof work.WORK_STATE_RESPONSES)[Action]>;
};

export function workSeed() {
  const claimed = claimedAttempt();
  claimed.attempt.projectId = '123';
  const result = work.FixResultSchema.parse({
    item: item(),
    trigger: 'fix_now',
    effect: 'deny',
    ok: false,
    pr: null,
    reason: 'low_confidence',
    failure: 'policy_denied',
    routing: null,
    attemptId: 'attempt-1',
  });
  // Scripted wire responses cover serialization without copying the Work state machine.
  const responses: Responses = {
    read: claimed.snapshot,
    replay: null,
    'save-triage': { kind: 'saved', snapshot: claimed.snapshot },
    claim: claimed,
    'save-question': result,
    'apply-answer': claimed,
    'begin-publication': claimed.snapshot,
    'record-publication': claimed.snapshot,
    finish: result,
    heartbeat: { renewed: true },
    abandon: result,
    'abort-publication': result,
  };
  const calls: Array<{ action: WorkStateAction; id: string; body: unknown }> = [];
  const ingress: Array<z.output<typeof work.FromHauntingSchema>> = [];
  return { work: { responses, calls, ingress } };
}

export function setupWork({ app, state }: EmulatorContext<ReturnType<typeof workSeed>>) {
  app.post('/internal/work-items/from-haunting', async (request) => {
    const input = work.FromHauntingSchema.parse(await request.req.json());
    if (input.projectId !== '123') return request.json({ message: 'Project not granted' }, 403);
    const created = !state.work.ingress.some((entry) => entry.eventId === input.eventId);
    state.work.ingress.push(input);
    return request.json({ item: item(), created });
  });
  for (const action of Object.keys(requests) as WorkStateAction[]) {
    app.post(`/internal/work-items/:id/${action}`, async (request) => {
      const body = requests[action].parse(await request.req.json());
      const projectId = 'caller' in body ? body.caller.projectId : body.projectId;
      if (projectId !== '123') return request.json({ message: 'Project not granted' }, 403);
      state.work.calls.push({ action, id: request.req.param('id'), body });
      return request.json(state.work.responses[action]);
    });
  }
}
