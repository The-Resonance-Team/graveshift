import { expect, test } from 'bun:test';
import { createEmulator } from 'emulate';

import { createDaemonApi } from '../../apps/daemon/src/api/client';
import { createPrivateApi } from '../../apps/daemon/src/api/transport';
import { createAudit } from '../../apps/daemon/src/audit';
import { loadBootConfig } from '../../apps/daemon/src/boot-config';
import { contextClient } from '../../apps/daemon/src/fix-context';
import { caller, diagnosis, item } from '../../apps/daemon/src/flow-fixtures';
import { apiEmulator, emulatePolicy, INTERNAL_TOKEN, PROJECT } from './graveshift-api';

test('a private client writes and reads a Haunting through HTTP, then reset restores the seed', async () => {
  const server = await createEmulator({ service: apiEmulator, port: 0 });
  const client = createDaemonApi(
    createPrivateApi({
      origin: server.url,
      token: INTERNAL_TOKEN,
      timeoutMs: 1000,
    }),
  );
  try {
    const original = await client.hauntings.get(PROJECT, 'incident-1');
    const saved = await client.hauntings.record({
      projectId: PROJECT,
      eventId: 'updated-event',
      view: { ...original, incident: { ...original.incident, state: 'resolved' } },
    });
    expect(saved.incident.state).toBe('resolved');
    expect((await client.hauntings.get(PROJECT, 'incident-1')).incident.state).toBe('resolved');
    await server.reset();
    expect((await client.hauntings.get(PROJECT, 'incident-1')).incident.state).toBe('diagnosed');
  } finally {
    await server.close();
  }
});

test('boot config, list and active reads use their authenticated wire contracts', async () => {
  const server = await createEmulator({ service: apiEmulator, port: 0 });
  const client = createDaemonApi(
    createPrivateApi({ origin: server.url, token: INTERNAL_TOKEN, timeoutMs: 1000 }),
  );
  try {
    expect(await loadBootConfig(client)).toEqual(server.snapshot().state.boot);
    expect((await client.hauntings.list(PROJECT)).map((view) => view.incident.id)).toEqual([
      'incident-1',
    ]);
    expect((await client.hauntings.active(PROJECT, 'checkout'))?.incident.id).toBe('incident-1');
    expect(await client.hauntings.active(PROJECT, 'missing')).toBeNull();
    await expect(client.hauntings.list('456')).rejects.toMatchObject({ status: 403 });
  } finally {
    await server.close();
  }
});

test('daemon audit resolves only after a matching Project-scoped acknowledgement', async () => {
  const server = await createEmulator({ service: apiEmulator, port: 0 });
  const client = createDaemonApi(
    createPrivateApi({ origin: server.url, token: INTERNAL_TOKEN, timeoutMs: 1000 }),
  );
  const draft = {
    key: 'daemon:emulate:1',
    actor: 'daemon',
    type: 'work.observed',
    payload: { workId: 'work-1' },
  };
  try {
    await expect(
      createAudit(client)(draft, { projectId: PROJECT, actor: 'daemon' }),
    ).resolves.toBeUndefined();
    expect(server.snapshot().state.audits).toEqual([draft]);
  } finally {
    await server.close();
  }
});

test('the Fix context resolves the deployed commit and Project-scoped policy facts over HTTP', async () => {
  const server = await createEmulator({ service: apiEmulator, port: 0 });
  const client = createDaemonApi(
    createPrivateApi({ origin: server.url, token: INTERNAL_TOKEN, timeoutMs: 1000 }),
  );
  try {
    const resolved = await contextClient(client, emulatePolicy)(
      { ...caller, projectId: PROJECT },
      { item: item(), version: 1, diagnosis },
    );
    expect(resolved.deploymentId).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(resolved.policy).toMatchObject({
      service: 'checkout',
      category: 'code_bug',
      signals: ['runtime.oom'],
    });
  } finally {
    await server.close();
  }
});
