import { createAdmissionHttp, createAuditHttp } from '@graveshift/actuator';
import { createHttpPublisher } from '@graveshift/events';
import { afterEach, expect, test } from 'bun:test';
import { createEmulator } from 'emulate';

import { envelope } from '../../apps/daemon/src/flow-fixtures';
import { runtimeClaim } from '../../packages/actuator/src/claims';
import { signed } from '../../packages/actuator/src/test-helpers';
import { apiEmulator, apiSeed, EVENT_TOKEN, INTERNAL_TOKEN, PROJECT } from './graveshift-api';

const opened: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((server) => server.close()));
});

test('Actuator claim and completion preserve the signed action and acknowledgement contracts', async () => {
  const server = await open();
  const admission = createAdmissionHttp({
    apiUrl: server.url,
    token: INTERNAL_TOKEN,
    projectId: PROJECT,
  });
  const claim = runtimeClaim(signed());
  const completion = {
    tokenId: claim.request.approval.tokenId,
    actionId: claim.request.action.id,
    requestHash: claim.requestHash,
    result: { status: 'executed', reason: 'executed' } as const,
  };
  expect(await admission.claim(claim)).toEqual({ kind: 'claimed' });
  expect(await admission.complete(completion)).toEqual({ kind: 'completed' });
  expect(server.snapshot().state.claims).toEqual([claim]);
  expect(server.snapshot().state.completions).toEqual([completion]);
  expect(server.snapshot().state.audits).toEqual([]);
});

test('Actuator completion rejects a failed handoff without a generic audit fallback', async () => {
  const seed = apiSeed();
  seed.faults['/internal/actions/complete'] = { status: 503, body: { message: 'Unavailable' } };
  const server = await open(seed);
  const admission = createAdmissionHttp({
    apiUrl: server.url,
    token: INTERNAL_TOKEN,
    projectId: PROJECT,
  });
  const claim = runtimeClaim(signed());
  await expect(
    admission.complete({
      tokenId: claim.request.approval.tokenId,
      actionId: claim.request.action.id,
      requestHash: claim.requestHash,
      result: { status: 'executed', reason: 'executed' },
    }),
  ).rejects.toMatchObject({ code: 'AUDIT_REJECTED' });
  expect(server.snapshot().state.completions).toEqual([]);
  expect(server.snapshot().state.audits).toEqual([]);
});

async function open(seed = apiSeed()) {
  const server = await createEmulator({ service: apiEmulator, seed, port: 0 });
  opened.push(server);
  return server;
}

test('the Actuator accepts an audit only when HTTP acknowledges the same key', async () => {
  const server = await open();
  const audit = createAuditHttp({ apiUrl: server.url, token: INTERNAL_TOKEN, projectId: PROJECT });
  await expect(
    audit({
      key: 'actuator:emulate:1',
      actor: 'actuator',
      type: 'actuator.admitted',
      payload: { reason: 'admitted' },
    }),
  ).resolves.toEqual({ key: 'actuator:emulate:1' });
  expect(server.snapshot().state.audits).toMatchObject([
    { key: 'actuator:emulate:1', actor: 'actuator' },
  ]);
});

test('the Actuator refuses a mismatched audit acknowledgement over HTTP', async () => {
  const seed = {
    ...apiSeed(),
    faults: { '/internal/audit': { status: 200, body: { key: 'a-different-key' } } },
  };
  const server = await open(seed);
  const audit = createAuditHttp({ apiUrl: server.url, token: INTERNAL_TOKEN, projectId: PROJECT });
  await expect(
    audit({
      key: 'actuator:emulate:1',
      actor: 'actuator',
      type: 'actuator.admitted',
      payload: {},
    }),
  ).rejects.toMatchObject({ code: 'AUDIT_ACK_INVALID' });
});

test('the Events publisher delivers a Project-scoped envelope through the public ingest route', async () => {
  const server = await open();
  const publisher = createHttpPublisher({ baseUrl: server.url, apiKey: EVENT_TOKEN });
  await expect(publisher.publish({ ...envelope, projectId: PROJECT })).resolves.toBeUndefined();
  expect(server.snapshot().state.events).toMatchObject([
    { id: 'event-one', projectId: PROJECT, service: 'checkout' },
  ]);
});
