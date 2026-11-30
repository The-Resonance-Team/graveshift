import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { openLocalSandbox } from './local-sandbox';
import { startLocalSupervisor } from './local-supervisor';

test('a supervisor removes an expired recorded sandbox without the original session', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-supervisor-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  let now = 1000;
  const cleaned = Promise.withResolvers<void>();
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async (name: string) => void running.delete(name),
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const state = join(parent, 'state');
  let supervisor: { stop: () => Promise<void> } | undefined;
  try {
    await openLocalSandbox({
      state,
      root,
      cwd,
      timeoutMs: 1000,
      lifetimeMs: 100,
      clock: () => now,
      client,
    });
    now = 1101;
    supervisor = await startLocalSupervisor({
      state,
      workspaceBase: parent,
      client,
      clock: () => now,
      intervalMs: 10,
      onCleanup: () => cleaned.resolve(),
    });
    await cleaned.promise;
    expect(running.size).toBe(0);
  } finally {
    await supervisor?.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

test('a failed cleanup remains recorded and is retried by the supervisor', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-supervisor-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  let now = 1000;
  let unavailable = true;
  const failed = Promise.withResolvers<void>();
  const cleaned = Promise.withResolvers<void>();
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async (name: string) => {
      if (unavailable) throw new Error('temporary outage');
      running.delete(name);
    },
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const state = join(parent, 'state');
  let supervisor: { stop: () => Promise<void> } | undefined;
  try {
    await openLocalSandbox({
      state,
      root,
      cwd,
      timeoutMs: 1000,
      lifetimeMs: 100,
      clock: () => now,
      client,
    });
    now = 1101;
    supervisor = await startLocalSupervisor({
      state,
      workspaceBase: parent,
      client,
      clock: () => now,
      intervalMs: 10,
      onFailure: () => failed.resolve(),
      onCleanup: () => cleaned.resolve(),
    });
    await failed.promise;
    expect(running.size).toBe(1);
    unavailable = false;
    await cleaned.promise;
    expect(running.size).toBe(0);
  } finally {
    await supervisor?.stop();
    await rm(parent, { recursive: true, force: true });
  }
});
