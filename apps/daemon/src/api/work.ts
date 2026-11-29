import { WORK_STATE_RESPONSES, type WorkRuntime, type WorkStateAction } from '@graveshift/work';

import type { PrivateApi } from './transport';

const statePath = (id: string, action: WorkStateAction) =>
  `/internal/work-items/${encodeURIComponent(id)}/${action}`;

export function createWorkClient(api: PrivateApi): WorkRuntime {
  return {
    read: (ref) =>
      api.post(statePath(ref.id, 'read'), { projectId: ref.projectId }, WORK_STATE_RESPONSES.read),
    replay: (caller, id, request) =>
      api.post(statePath(id, 'replay'), { caller, request }, WORK_STATE_RESPONSES.replay),
    saveTriage: (caller, id, input) =>
      api.post(
        statePath(id, 'save-triage'),
        { caller, input },
        WORK_STATE_RESPONSES['save-triage'],
      ),
    claim: (caller, id, input) =>
      api.post(statePath(id, 'claim'), { caller, input }, WORK_STATE_RESPONSES.claim),
    saveQuestion: (caller, id, input) =>
      api.post(
        statePath(id, 'save-question'),
        { caller, input },
        WORK_STATE_RESPONSES['save-question'],
      ),
    applyAnswer: (caller, id, input) =>
      api.post(
        statePath(id, 'apply-answer'),
        { caller, input },
        WORK_STATE_RESPONSES['apply-answer'],
      ),
    beginPublication: (caller, id, input) =>
      api.post(
        statePath(id, 'begin-publication'),
        { caller, input },
        WORK_STATE_RESPONSES['begin-publication'],
      ),
    recordPublication: (caller, id, input) =>
      api.post(
        statePath(id, 'record-publication'),
        { caller, input },
        WORK_STATE_RESPONSES['record-publication'],
      ),
    finish: (caller, id, input) =>
      api.post(statePath(id, 'finish'), { caller, input }, WORK_STATE_RESPONSES.finish),
    heartbeat: (caller, id, input) =>
      api.post(statePath(id, 'heartbeat'), { caller, input }, WORK_STATE_RESPONSES.heartbeat),
    abandon: (caller, id, input) =>
      api.post(statePath(id, 'abandon'), { caller, input }, WORK_STATE_RESPONSES.abandon),
    abortPublication: (caller, id, input) =>
      api.post(
        statePath(id, 'abort-publication'),
        { caller, input },
        WORK_STATE_RESPONSES['abort-publication'],
      ),
  };
}
