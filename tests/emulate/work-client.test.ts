import type { WorkStateAction } from '@graveshift/work';
import { expect, test } from 'bun:test';
import { createEmulator } from 'emulate';

import { createDaemonApi } from '../../apps/daemon/src/api/client';
import { createPrivateApi } from '../../apps/daemon/src/api/transport';
import { caller } from '../../apps/daemon/src/flow-fixtures';
import { apiEmulator, apiSeed, INTERNAL_TOKEN, PROJECT } from './graveshift-api';
import { workCases } from './work-cases';

const cases = workCases({ ...caller, projectId: PROJECT, workerId: 'worker-1' }, 'work /1?');

test.each(Object.keys(cases) as WorkStateAction[])(
  'Work %s preserves its typed HTTP contract',
  async (action) => {
    const server = await createEmulator({ service: apiEmulator, port: 0 });
    const api = createDaemonApi(
      createPrivateApi({ origin: server.url, token: INTERNAL_TOKEN, timeoutMs: 1000 }),
    );
    try {
      const fixture = cases[action];
      const result = await fixture.send(api.work);
      expect(result).toEqual(server.snapshot().state.work.responses[action]);
      expect(server.snapshot().state.work.calls).toEqual([
        { action, id: 'work /1?', body: fixture.body },
      ]);
    } finally {
      await server.close();
    }
  },
);

test('Work ingress carries the Event and Haunting identity under its Project', async () => {
  const server = await createEmulator({ service: apiEmulator, port: 0 });
  const api = createDaemonApi(
    createPrivateApi({ origin: server.url, token: INTERNAL_TOKEN, timeoutMs: 1000 }),
  );
  try {
    expect(await api.workFromHaunting(PROJECT, 'event-one', 'incident-1')).toMatchObject({
      created: true,
      item: { id: 'work-1' },
    });
    expect(server.snapshot().state.work.ingress).toEqual([
      { projectId: PROJECT, eventId: 'event-one', incidentId: 'incident-1' },
    ]);
    await expect(api.work.read({ projectId: '456', id: 'work-1' })).rejects.toMatchObject({
      status: 403,
    });
  } finally {
    await server.close();
  }
});

// Write conflicts must keep their canonical code; read failures have separate coverage.
test('Work state calls preserve canonical conflicts from the remote API', async () => {
  const seed = apiSeed();
  seed.faults['/internal/work-items/work-1/claim'] = {
    status: 409,
    body: {
      code: 'STATE_CHANGED',
      status: 409,
      message: 'The Work version changed',
    },
  };
  const server = await createEmulator({ service: apiEmulator, seed, port: 0 });
  const api = createDaemonApi(
    createPrivateApi({ origin: server.url, token: INTERNAL_TOKEN, timeoutMs: 1000 }),
  );
  try {
    await expect(
      api.work.claim({ ...caller, projectId: PROJECT }, 'work-1', {
        expectedVersion: 0,
        command: { kind: 'fix_now', body: {} },
      }),
    ).rejects.toMatchObject({ code: 'STATE_CHANGED', status: 409 });
  } finally {
    await server.close();
  }
});
