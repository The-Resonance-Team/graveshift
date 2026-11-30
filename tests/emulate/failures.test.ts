import { afterEach, expect, test } from 'bun:test';
import { createEmulator } from 'emulate';

import { createDaemonApi } from '../../apps/daemon/src/api/client';
import { createPrivateApi } from '../../apps/daemon/src/api/transport';
import { contextClient } from '../../apps/daemon/src/fix-context';
import { caller, diagnosis, item } from '../../apps/daemon/src/flow-fixtures';
import { apiEmulator, apiSeed, emulatePolicy, INTERNAL_TOKEN, PROJECT } from './graveshift-api';

const opened: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((server) => server.close()));
});

async function open(seed = apiSeed(), token = INTERNAL_TOKEN) {
  const server = await createEmulator({ service: apiEmulator, seed, port: 0 });
  opened.push(server);
  const client = createDaemonApi(createPrivateApi({ origin: server.url, token, timeoutMs: 1000 }));
  return { server, client };
}

test('private clients reject incorrect credentials and a foreign Project', async () => {
  const wrong = await open(apiSeed(), 'incorrect-token');
  await expect(wrong.client.hauntings.get(PROJECT, 'incident-1')).rejects.toMatchObject({
    status: 401,
  });
  const correct = await open();
  await expect(correct.client.hauntings.get('456', 'incident-1')).rejects.toMatchObject({
    status: 403,
  });
});

test('a malformed successful response is rejected at the HTTP client boundary', async () => {
  const seed = {
    ...apiSeed(),
    faults: { '/internal/hauntings/get': { status: 200, body: { incident: {} } } },
  };
  const { client } = await open(seed);
  await expect(client.hauntings.get(PROJECT, 'incident-1')).rejects.toMatchObject({ status: 502 });
});

test('a Work conflict retains its canonical code and status over HTTP', async () => {
  const seed = {
    ...apiSeed(),
    faults: {
      '/internal/work-items/work-1/read': {
        status: 409,
        body: { code: 'STATE_CHANGED', status: 409, message: 'The Work version changed' },
      },
    },
  };
  const { client } = await open(seed);
  await expect(client.work.read({ projectId: PROJECT, id: 'work-1' })).rejects.toMatchObject({
    code: 'STATE_CHANGED',
    status: 409,
  });
});

test('Fix context rejects inconsistent facts after both HTTP responses have been parsed', async () => {
  const seed = apiSeed();
  seed.facts.confidence = 0.1;
  const { client } = await open(seed);
  await expect(
    contextClient(client, emulatePolicy)(
      { ...caller, projectId: PROJECT },
      { item: item(), version: 1, diagnosis },
    ),
  ).rejects.toMatchObject({ failure: 'invalid_context' });
});
