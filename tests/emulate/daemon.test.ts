import 'reflect-metadata';
import { HttpClient } from '@nestjs/http-client';
import { afterEach, expect, test } from 'bun:test';
import { createEmulator } from 'emulate';

import { DaemonReadClient } from '../../apps/api/src/api/daemon/read.client';
import { DaemonWorkClient } from '../../apps/api/src/api/daemon/work.client';
import { DaemonUnavailableError } from '../../apps/api/src/mcp/mcp.errors';
import { caller } from '../../apps/daemon/src/flow-fixtures';
import { PROJECT } from './graveshift-api';
import { daemonEmulator, DAEMON_TOKEN } from './graveshift-daemon';

const opened: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((server) => server.close()));
});

async function open(token = DAEMON_TOKEN) {
  const server = await createEmulator({ service: daemonEmulator, port: 0 });
  opened.push(server);
  const http = new HttpClient({
    baseUrl: server.url,
    retry: false,
    timeout: 1000,
    headers: { authorization: `Bearer ${token}` },
  });
  return { reads: new DaemonReadClient(http), commands: new DaemonWorkClient(http) };
}

test('the API read client uses the real daemon read contract over Emulate HTTP', async () => {
  const { reads } = await open();
  expect(await reads.listServices(PROJECT)).toEqual([{ name: 'checkout', status: 'diagnosed' }]);
  expect((await reads.listIncidents(PROJECT))[0]?.incident.id).toBe('incident-1');
  expect((await reads.getIncident(PROJECT, 'incident-1'))?.incident.service).toBe('checkout');
  expect(await reads.getIncident(PROJECT, 'missing')).toBeUndefined();
  expect(await reads.tailLogs(PROJECT, 'checkout', 2)).toEqual(['first line', 'second line']);
  expect(await reads.queryMetric(PROJECT, 'up')).toBe(0.2);
  expect(await reads.getCounters(PROJECT, 'incident-1')).toMatchObject({
    source: 'wired',
    counters: { diagnosisLoops: 1 },
  });
  expect(await reads.policyContext(PROJECT, 'incident-1')).toMatchObject({
    service: 'checkout',
    category: 'code_bug',
  });
});

test('Work clients send all three command contracts through the real daemon handler', async () => {
  const { commands } = await open();
  const owner = { ...caller, projectId: PROJECT };
  expect((await commands.triage(owner, 'work-1', { assignee: 'needs_human' })).item.id).toBe(
    'work-1',
  );
  expect(await commands.fixNow(owner, 'work-1', { note: 'Review memory usage' })).toMatchObject({
    failure: 'policy_denied',
    ok: false,
  });
  expect(
    await commands.answer(owner, 'work-1', {
      attemptId: 'attempt-1',
      questionId: 'question-1',
      params: { VERSION: '1' },
    }),
  ).toMatchObject({ failure: 'policy_denied' });
  await expect(commands.fixNow({ ...owner, projectId: '456' }, 'work-1', {})).rejects.toMatchObject(
    { code: 'PROJECT_FORBIDDEN', status: 403 },
  );
});

test('read clients classify a daemon authentication failure', async () => {
  const { reads } = await open('incorrect-token');
  await expect(reads.listServices(PROJECT)).rejects.toThrow(DaemonUnavailableError);
});
