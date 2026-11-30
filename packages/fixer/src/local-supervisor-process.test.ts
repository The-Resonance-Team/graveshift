import { access, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

test('a standalone supervisor removes a sandbox after its creator is killed', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'graveshift-supervisor-'));
  const root = join(parent, 'fixer-fixture');
  const cwd = join(root, 'work');
  const state = join(parent, 'state');
  const tool = join(import.meta.dir, 'test-fixtures/fake-sbx');
  const marker = join(parent, 'running');
  await mkdir(cwd, { recursive: true });
  let child: ReturnType<typeof Bun.spawn> | undefined;
  let creator: ReturnType<typeof Bun.spawn> | undefined;
  try {
    const created = Bun.spawn(
      [
        process.execPath,
        '-e',
        `
      import { writeFile } from 'node:fs/promises';
      import { openLocalSandbox } from ${JSON.stringify(join(import.meta.dir, 'local-sandbox.ts'))};
      const [state, root, cwd, marker] = process.argv.slice(1);
      const client = {
        create: async (name) => writeFile(marker, name),
        remove: async () => {}, exists: async () => false,
        exec: async () => ({ exitCode: 0, stdout: '', timedOut: false }),
      };
      await openLocalSandbox({ state, root, cwd, timeoutMs: 1000, lifetimeMs: 100,
        clock: () => Date.now() - 200, client });
      console.log('created');
      await Bun.sleep(30000);
    `,
        state,
        root,
        cwd,
        marker,
      ],
      {
        env: { HOME: parent, PATH: process.env.PATH ?? '/usr/bin:/bin' },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'ignore',
      },
    );
    creator = created;
    const ready = await created.stdout.getReader().read();
    expect(new TextDecoder().decode(ready.value)).toContain('created');
    created.kill('SIGKILL');
    await created.exited;
    const spawned = Bun.spawn(
      [process.execPath, join(import.meta.dir, 'local-supervisor-main.ts')],
      {
        env: {
          HOME: parent,
          PATH: process.env.PATH ?? '/usr/bin:/bin',
          GRAVESHIFT_SANDBOX_STATE: state,
          GRAVESHIFT_SANDBOX_WORK_ROOT: parent,
          GRAVESHIFT_SBX_BIN: tool,
        },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'ignore',
      },
    );
    child = spawned;
    const message = await spawned.stdout.getReader().read();
    expect(new TextDecoder().decode(message.value)).toContain('sandbox cleanup confirmed');
    expect(await Bun.file(marker).exists()).toBe(false);
    await expect(access(root)).rejects.toThrow();
  } finally {
    if (creator && creator.exitCode === null) {
      creator.kill('SIGKILL');
      await creator.exited;
    }
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
      await child.exited;
    }
    await rm(parent, { recursive: true, force: true });
  }
});
