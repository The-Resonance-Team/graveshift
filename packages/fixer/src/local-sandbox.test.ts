import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { openLocalSandbox, recoverLocalSandbox } from './local-sandbox';

test('keeps one sandbox admission until its removal is confirmed', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const work = join(root, 'work');
  const state = join(parent, 'state');
  await mkdir(work, { recursive: true });
  const running = new Set<string>();
  const client = {
    create: async (name: string) => {
      running.add(name);
    },
    remove: async (name: string) => {
      running.delete(name);
    },
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const input = { state, root, cwd: work, timeoutMs: 1000, client };
  try {
    const first = await openLocalSandbox(input);
    expect(running.size).toBe(1);
    await expect(openLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    await first.close();
    expect(running.size).toBe(0);
    await expect(openLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    await rm(root, { recursive: true, force: true });
    await first.finalize?.();
    await mkdir(work, { recursive: true });
    const second = await openLocalSandbox(input);
    expect(running.size).toBe(1);
    await second.close();
    await rm(root, { recursive: true, force: true });
    await second.finalize?.();
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('keeps admission closed if removal does not delete the sandbox', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async () => {},
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const input = { state: join(parent, 'state'), root, cwd, timeoutMs: 1000, client };
  try {
    const session = await openLocalSandbox(input);
    await expect(session.close()).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    await expect(openLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(1);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('does not run commands after sandbox cleanup begins', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  let calls = 0;
  const client = {
    create: async () => {},
    remove: async () => {},
    exists: async () => false,
    exec: async () => {
      calls++;
      return { exitCode: 0, stdout: '', timedOut: false };
    },
  };
  try {
    const session = await openLocalSandbox({
      state: join(parent, 'state'),
      workspaceBase: parent,
      root,
      cwd,
      timeoutMs: 1000,
      client,
    });
    await session.close();
    await expect(
      session.run({ argv: ['true'], cwd, root, env: {}, timeoutMs: 100, noNetwork: true }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(calls).toBe(0);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('recovery waits for expiry and an old session cannot remove a new sandbox', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  let now = 1000;
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async (sandbox: string) => void running.delete(sandbox),
    exists: async (sandbox: string) => running.has(sandbox),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const input = {
    state: join(parent, 'state'),
    workspaceBase: parent,
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    clock: () => now,
    client,
  };
  try {
    const old = await openLocalSandbox(input);
    await expect(recoverLocalSandbox(input)).rejects.toMatchObject({
      code: 'SANDBOX_UNAVAILABLE',
    });
    now = 1101;
    await recoverLocalSandbox(input);
    await mkdir(cwd, { recursive: true });
    const current = await openLocalSandbox(input);
    await expect(old.close()).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(1);
    await current.close();
    expect(running.size).toBe(0);
    await rm(root, { recursive: true, force: true });
    await current.finalize?.();
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('rejects a journal inside the sandbox workspace before creating a sandbox', async () => {
  const root = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const cwd = join(root, 'work');
  await mkdir(cwd);
  let created = false;
  const client = {
    create: async () => {
      created = true;
    },
    remove: async () => {},
    exists: async () => false,
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  try {
    await expect(
      openLocalSandbox({ state: join(root, 'state'), root, cwd, timeoutMs: 1000, client }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(created).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('attempts cleanup after an uncertain create but retains its admission record', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  const running = new Set<string>();
  let name = '';
  let now = 1000;
  const client = {
    create: async (sandbox: string) => {
      name = sandbox;
      running.add(sandbox);
      throw new Error('creation response lost');
    },
    remove: async (sandbox: string) => void running.delete(sandbox),
    exists: async (sandbox: string) => running.has(sandbox),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const input = {
    state: join(parent, 'state'),
    workspaceBase: parent,
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    clock: () => now,
    client,
  };
  try {
    await expect(openLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(0);
    await expect(openLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    running.add(name);
    now = 1101;
    await expect(recoverLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(0);
    await expect(openLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('an expired session refuses commands and removes its sandbox', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  let now = 1000;
  let calls = 0;
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async (name: string) => void running.delete(name),
    exists: async (name: string) => running.has(name),
    exec: async () => {
      calls++;
      return { exitCode: 0, stdout: '', timedOut: false };
    },
  };
  try {
    const session = await openLocalSandbox({
      state: join(parent, 'state'),
      workspaceBase: parent,
      root,
      cwd,
      timeoutMs: 1000,
      lifetimeMs: 100,
      clock: () => now,
      client,
    });
    now = 1101;
    await expect(
      session.run({ argv: ['true'], root, cwd, env: {}, timeoutMs: 100, noNetwork: true }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(calls).toBe(0);
    expect(running.size).toBe(0);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('a sandbox that finishes creating after its lifetime is removed before admission', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  let now = 1000;
  const running = new Set<string>();
  const client = {
    create: async (name: string) => {
      running.add(name);
      now = 1200;
    },
    remove: async (name: string) => void running.delete(name),
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  try {
    await expect(
      openLocalSandbox({
        state: join(parent, 'state'),
        workspaceBase: parent,
        root,
        cwd,
        timeoutMs: 1000,
        lifetimeMs: 100,
        clock: () => now,
        client,
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(0);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
