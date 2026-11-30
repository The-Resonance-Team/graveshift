import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { z } from 'zod';

import { FixerFault } from './faults';
import { withSandboxLock } from './sandbox-lock';
import { removeSandboxWorkspace } from './sandbox-workspace';
import { PreAdmissionFailure } from './verification-session';
import type { CommandResult, SandboxRequest } from './sandbox';
import type { VerificationSession } from './verification-session';

export interface LocalSandboxClient {
  readonly create: (name: string, root: string, timeoutMs: number) => Promise<void>;
  readonly remove: (name: string) => Promise<void>;
  readonly exists: (name: string) => Promise<boolean>;
  readonly exec: (name: string, request: SandboxRequest) => Promise<CommandResult>;
}

export interface LocalRecoveryInput {
  readonly state: string;
  readonly workspaceBase?: string;
  readonly clock?: () => number;
  readonly client: LocalSandboxClient;
}

export interface LocalSandboxInput extends LocalRecoveryInput {
  readonly root: string;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly lifetimeMs?: number;
}

const Journal = z
  .object({
    version: z.literal(2),
    name: z.string().regex(/^graveshift-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/),
    expiresAt: z.number().int().nonnegative(),
    workspace: z
      .object({
        path: z.string().min(1),
        device: z.number().int().nonnegative(),
        inode: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

async function syncDirectory(path: string): Promise<void> {
  const directory = await open(path, 'r');
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

function inside(root: string, path: string): boolean {
  const local = relative(root, path);
  return local === '' || (local !== '..' && !local.startsWith(`..${sep}`) && !isAbsolute(local));
}

async function checkParent(state: string): Promise<void> {
  const parent = await lstat(dirname(state));
  if (
    !isAbsolute(state) ||
    !parent.isDirectory() ||
    (parent.mode & 0o022) !== 0 ||
    (typeof process.getuid === 'function' && parent.uid !== process.getuid())
  )
    throw new Error('unsafe sandbox state parent');
}

async function checkState(state: string): Promise<void> {
  await checkParent(state);
  const info = await lstat(state);
  if (
    !info.isDirectory() ||
    (info.mode & 0o077) !== 0 ||
    (typeof process.getuid === 'function' && info.uid !== process.getuid())
  )
    throw new Error('unsafe sandbox state');
}

async function prepareState(input: LocalSandboxInput): Promise<void> {
  try {
    if (
      !isAbsolute(input.root) ||
      !isAbsolute(input.cwd) ||
      !isAbsolute(input.state) ||
      resolve(input.cwd) !== join(resolve(input.root), 'work') ||
      inside(resolve(input.root), resolve(input.state))
    )
      throw new Error('unsafe sandbox paths');
    const root = await realpath(input.root);
    if (!(await lstat(input.root)).isDirectory()) throw new Error('unsafe sandbox root');
    if ((await realpath(input.cwd)) !== join(root, 'work')) throw new Error('unsafe workspace');
    await checkParent(input.state);
    try {
      await mkdir(input.state, { mode: 0o700 });
      await syncDirectory(dirname(input.state));
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
    }
    await checkState(input.state);
    if (inside(root, await realpath(input.state))) throw new Error('unsafe sandbox state');
  } catch {
    throw new PreAdmissionFailure('sandbox state is unavailable');
  }
}

export async function openLocalSandbox(input: LocalSandboxInput): Promise<VerificationSession> {
  const name = `graveshift-${randomUUID()}`;
  const journal = join(input.state, 'active.json');
  const ready = join(input.state, `${name}.ready`);
  const lifetimeMs = input.lifetimeMs ?? 900_000;
  const now = (input.clock ?? Date.now)();
  if (
    !Number.isSafeInteger(input.timeoutMs) ||
    input.timeoutMs < 1 ||
    input.timeoutMs > 120_000 ||
    !Number.isSafeInteger(lifetimeMs) ||
    lifetimeMs < 1 ||
    lifetimeMs > 86_400_000 ||
    !Number.isSafeInteger(now) ||
    now < 0 ||
    !Number.isSafeInteger(now + lifetimeMs)
  ) {
    throw new PreAdmissionFailure('sandbox lifetime is invalid');
  }
  await prepareState(input);
  let record: z.infer<typeof Journal>;
  try {
    const rootInfo = await lstat(input.root);
    record = Journal.parse({
      version: 2,
      name,
      expiresAt: now + lifetimeMs,
      workspace: { path: await realpath(input.root), device: rootInfo.dev, inode: rootInfo.ino },
    });
  } catch {
    throw new PreAdmissionFailure('sandbox workspace identity is unavailable');
  }
  try {
    const file = await open(journal, 'wx', 0o600);
    try {
      await file.writeFile(JSON.stringify(record));
      await file.sync();
    } finally {
      await file.close();
    }
    await syncDirectory(input.state);
  } catch {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox admission is unavailable');
  }

  try {
    await input.client.create(name, input.root, input.timeoutMs);
    const file = await open(ready, 'wx', 0o600);
    try {
      await file.writeFile(name);
      await file.sync();
    } finally {
      await file.close();
    }
    await syncDirectory(input.state);
  } catch {
    // A failed create may still complete remotely; retain its journal entry.
    try {
      await input.client.remove(name);
    } catch {
      // Recovery must keep attempting the recorded name.
    }
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox creation is uncertain');
  }

  const createdAt = (input.clock ?? Date.now)();
  if (!Number.isSafeInteger(createdAt) || createdAt < now || createdAt >= now + lifetimeMs) {
    await disposeSandbox(input, name, 'stop');
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox lifetime expired');
  }
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= disposeSandbox(input, name, 'stop'));
  return {
    run: async (request) => {
      if (
        closing ||
        request.root !== input.root ||
        request.cwd !== input.cwd ||
        request.noNetwork !== true
      ) {
        throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox session is unavailable');
      }
      const current = (input.clock ?? Date.now)();
      if (!Number.isSafeInteger(current) || current < now || current >= now + lifetimeMs) {
        await close();
        throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox lifetime expired');
      }
      if (!Number.isSafeInteger(request.timeoutMs) || request.timeoutMs < 1) {
        throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox command timeout is invalid');
      }
      return input.client.exec(name, {
        ...request,
        timeoutMs: Math.min(request.timeoutMs, now + lifetimeMs - current),
      });
    },
    close,
    finalize: async () => {
      if (!closing) throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox is not closed');
      await closing;
      await disposeSandbox(input, name, 'release');
    },
  };
}

async function disposeSandbox(
  input: LocalRecoveryInput,
  expected: string,
  mode: 'stop' | 'release' | 'recover',
): Promise<void> {
  try {
    await checkState(input.state);
    await withSandboxLock(input.state, async () => {
      const journal = Journal.parse(
        JSON.parse(await readFile(join(input.state, 'active.json'), 'utf8')),
      );
      if (journal.name !== expected) throw new Error('sandbox identity changed');
      const readyPath = join(input.state, `${expected}.ready`);
      let ready: string | undefined;
      try {
        ready = await readFile(readyPath, 'utf8');
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
      }
      await input.client.remove(expected);
      if (ready !== expected) throw new Error('sandbox creation is uncertain');
      if (await input.client.exists(expected)) throw new Error('sandbox still exists');
      if (mode === 'stop') return;
      if (mode === 'release') {
        try {
          await lstat(journal.workspace.path);
          throw new Error('workspace is still present');
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
            throw error;
          }
        }
      }
      if (mode === 'recover' && input.workspaceBase !== undefined) {
        await removeSandboxWorkspace(journal.workspace, input.workspaceBase);
      }
      await unlink(join(input.state, 'active.json'));
      await syncDirectory(input.state);
      await unlink(readyPath);
      await syncDirectory(input.state);
    });
  } catch {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox deletion is unconfirmed');
  }
}

export async function recoverLocalSandbox(input: LocalRecoveryInput): Promise<void> {
  let journal: z.infer<typeof Journal>;
  try {
    await checkState(input.state);
    if (input.workspaceBase === undefined || !isAbsolute(input.workspaceBase)) {
      throw new Error('workspace root is unavailable');
    }
    await checkParent(join(input.workspaceBase, 'workspace'));
    journal = Journal.parse(JSON.parse(await readFile(join(input.state, 'active.json'), 'utf8')));
    const now = (input.clock ?? Date.now)();
    if (!Number.isSafeInteger(now) || now < journal.expiresAt) {
      throw new Error('sandbox is not expired');
    }
  } catch {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox recovery is unavailable');
  }
  await disposeSandbox(input, journal.name, 'recover');
}

export async function localSandboxDue(input: LocalRecoveryInput): Promise<boolean> {
  try {
    await checkState(input.state);
    let text: string;
    try {
      text = await readFile(join(input.state, 'active.json'), 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
      throw error;
    }
    const journal = Journal.parse(JSON.parse(text));
    const now = (input.clock ?? Date.now)();
    if (!Number.isSafeInteger(now) || now < 0) throw new Error('invalid clock');
    return now >= journal.expiresAt;
  } catch {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox recovery is unavailable');
  }
}
