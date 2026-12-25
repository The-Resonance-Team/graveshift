import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { openLocalSandbox, recoverLocalSandbox } from './local-sandbox';

test('recovery removes the recorded disposable workspace after sandbox deletion', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-recovery-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  const state = join(parent, 'state');
  await mkdir(cwd, { recursive: true });
  await writeFile(join(cwd, 'source.txt'), 'fixture');
  let now = 1000;
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async (name: string) => void running.delete(name),
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const input = {
    state,
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    workspaceBase: parent,
    clock: () => now,
    client,
  };
  try {
    await openLocalSandbox(input);
    now = 1101;
    await recoverLocalSandbox(input);
    expect(running.size).toBe(0);
    await expect(access(root)).rejects.toThrow();
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('recovery retains the record and preserves a replacement workspace', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-recovery-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  const state = join(parent, 'state');
  await mkdir(cwd, { recursive: true });
  let now = 1000;
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async (name: string) => void running.delete(name),
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const input = {
    state,
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    workspaceBase: parent,
    clock: () => now,
    client,
  };
  try {
    await openLocalSandbox(input);
    await rename(root, join(parent, 'original'));
    await mkdir(root);
    await writeFile(join(root, 'keep.txt'), 'unrelated fixture');
    now = 1101;
    await expect(recoverLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(await readFile(join(root, 'keep.txt'), 'utf8')).toBe('unrelated fixture');
    await expect(openLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('a crash after sandbox deletion still leaves the workspace recoverable', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-recovery-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  const state = join(parent, 'state');
  await mkdir(cwd, { recursive: true });
  let now = 1000;
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async (name: string) => void running.delete(name),
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const input = {
    state,
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    workspaceBase: parent,
    clock: () => now,
    client,
  };
  try {
    const session = await openLocalSandbox(input);
    await session.close();
    await expect(session.finalize?.()).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    await access(root);
    now = 1101;
    await recoverLocalSandbox(input);
    await expect(access(root)).rejects.toThrow();
    await mkdir(cwd, { recursive: true });
    const next = await openLocalSandbox(input);
    await next.close();
    await rm(root, { recursive: true, force: true });
    await next.finalize?.();
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('recovery without an approved workspace root leaves the sandbox recorded', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-recovery-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  let now = 1000;
  const running = new Set<string>();
  const client = {
    create: async (name: string) => void running.add(name),
    remove: async (name: string) => void running.delete(name),
    exists: async (name: string) => running.has(name),
    exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
  };
  const input = {
    state: join(parent, 'state'),
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    clock: () => now,
    client,
  };
  try {
    await openLocalSandbox(input);
    now = 1101;
    await expect(recoverLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(1);
    await recoverLocalSandbox({ ...input, workspaceBase: parent });
    expect(running.size).toBe(0);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
