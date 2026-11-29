import type { WorkCaller, WorkRuntime, WorkStateAction, SaveQuestion } from '@graveshift/work';

import { pr } from '../../apps/daemon/src/flow-fixtures';
import { workSeed } from './work';

interface ContractCase {
  send(api: WorkRuntime): Promise<unknown>;
  body: unknown;
}

export function workCases(caller: WorkCaller, id: string) {
  const request = { kind: 'fix_now', body: { note: 'Check the deployed commit' } } as const;
  const fence = { expectedVersion: 1, attemptId: 'attempt-1', attemptVersion: 0 };
  const triage = { expectedVersion: 1, body: { assignee: 'needs_human' } };
  const claim = { expectedVersion: 1, command: request };
  const question: SaveQuestion = {
    ...fence,
    progress: {
      version: 1,
      phase: 'awaiting_answer',
      attemptId: fence.attemptId,
      selectedAgent: { name: 'Assigned Agent', slug: 'assigned-agent' },
      text: 'Repair the defect',
      params: {},
      missing: ['VERSION'],
      question: 'Which version?',
    },
  };
  const answer = {
    expectedVersion: 1,
    attemptVersion: 0,
    body: {
      attemptId: fence.attemptId,
      questionId: 'question-1',
      params: { VERSION: '1' },
    },
  };
  const begin = { ...fence, intent: { repo: pr.repo, branch: pr.branch, baseSha: 'base-1' } };
  const publication = { ...fence, pr, baseSha: 'base-1' };
  const {
    item: _item,
    trigger: _trigger,
    attemptId: _attemptId,
    ...outcome
  } = workSeed().work.responses.finish;
  const finish = { ...fence, state: 'failed' as const, outcome };
  const heartbeat = { attemptId: fence.attemptId, workerId: 'worker-1' };
  const abort = { ...fence, outcome };
  return {
    read: {
      send: (api) => api.read({ projectId: caller.projectId, id }),
      body: { projectId: caller.projectId },
    },
    replay: { send: (api) => api.replay(caller, id, request), body: { caller, request } },
    'save-triage': {
      send: (api) => api.saveTriage(caller, id, triage),
      body: { caller, input: triage },
    },
    claim: { send: (api) => api.claim(caller, id, claim), body: { caller, input: claim } },
    'save-question': {
      send: (api) => api.saveQuestion(caller, id, question),
      body: { caller, input: question },
    },
    'apply-answer': {
      send: (api) => api.applyAnswer(caller, id, answer),
      body: { caller, input: answer },
    },
    'begin-publication': {
      send: (api) => api.beginPublication(caller, id, begin),
      body: { caller, input: begin },
    },
    'record-publication': {
      send: (api) => api.recordPublication(caller, id, publication),
      body: { caller, input: publication },
    },
    finish: { send: (api) => api.finish(caller, id, finish), body: { caller, input: finish } },
    heartbeat: {
      send: (api) => api.heartbeat(caller, id, heartbeat),
      body: { caller, input: heartbeat },
    },
    abandon: { send: (api) => api.abandon(caller, id, fence), body: { caller, input: fence } },
    'abort-publication': {
      send: (api) => api.abortPublication(caller, id, abort),
      body: { caller, input: abort },
    },
  } satisfies Record<WorkStateAction, ContractCase>;
}
