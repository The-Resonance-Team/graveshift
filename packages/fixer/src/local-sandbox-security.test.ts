import { access, chmod, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { openLocalSandbox, recoverLocalSandbox } from './local-sandbox';
import { PreAdmissionFailure } from './verification-session';

test('rejects journal storage under a directory writable by other users', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
  await chmod(parent, 0o777);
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
      openLocalSandbox({ state: join(parent, 'state'), root, cwd, timeoutMs: 1000, client }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(created).toBe(false);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('an invalid recovery clock cannot terminate a live sandbox', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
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
    workspaceBase: parent,
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    clock: () => now,
    client,
  };
  try {
    const session = await openLocalSandbox(input);
    now = Number.NaN;
    await expect(recoverLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(1);
    await session.close();
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('recovery refuses state whose parent is no longer private', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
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
    workspaceBase: parent,
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    clock: () => now,
    client,
  };
  try {
    const session = await openLocalSandbox(input);
    now = 1101;
    await chmod(parent, 0o777);
    await expect(recoverLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(1);
    await chmod(parent, 0o700);
    await session.close();
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('an existing admission record fails before sandbox creation', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  const state = join(parent, 'state');
  await mkdir(cwd, { recursive: true });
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
    await mkdir(state, { mode: 0o700 });
    await writeFile(join(state, 'active.json'), '{"version":1}');
    await expect(
      openLocalSandbox({ state, root, cwd, timeoutMs: 1000, client }),
    ).rejects.toBeInstanceOf(PreAdmissionFailure);
    expect(created).toBe(false);
    await access(root);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('cleanup ownership is released if its supervising process exits', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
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
    workspaceBase: parent,
    root,
    cwd,
    timeoutMs: 1000,
    lifetimeMs: 100,
    clock: () => now,
    client,
  };
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    await openLocalSandbox(input);
    now = 1101;
    const spawned = Bun.spawn(
      [
        process.execPath,
        '-e',
        `
      import { dlopen, FFIType } from 'bun:ffi';
      import { open } from 'node:fs/promises';
      const file = await open(process.argv[1], 'a+', 0o600);
      const lib = dlopen(process.platform === 'darwin' ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6', {
        flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
      });
      if (lib.symbols.flock(file.fd, 6) !== 0) process.exit(1);
      console.log('locked');
      await Bun.sleep(30000);
    `,
        join(input.state, 'cleanup.lock'),
      ],
      {
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: parent },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'ignore',
      },
    );
    child = spawned;
    const reader = spawned.stdout.getReader();
    const message = await reader.read();
    expect(new TextDecoder().decode(message.value)).toContain('locked');
    await expect(recoverLocalSandbox(input)).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(running.size).toBe(1);
    child.kill('SIGKILL');
    await child.exited;
    await recoverLocalSandbox(input);
    expect(running.size).toBe(0);
  } finally {
    if (child && child.exitCode === null) {
      child.kill('SIGKILL');
      await child.exited;
    }
    await rm(parent, { recursive: true, force: true });
  }
});

test('rejects invalid creation deadlines before admitting a sandbox', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-lifecycle-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  await mkdir(cwd, { recursive: true });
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
      openLocalSandbox({ state: join(parent, 'state'), root, cwd, timeoutMs: 0, client }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(created).toBe(false);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
