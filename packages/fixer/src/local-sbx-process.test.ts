import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { createSbxInvoker } from './local-sbx-process';

test('the sbx process receives an allowlisted environment without host credentials', async () => {
  const home = await mkdtemp(join(tmpdir(), 'graveshift-sbx-home-'));
  const previous = process.env.GRAVESHIFT_SBX_TEST_SECRET;
  process.env.GRAVESHIFT_SBX_TEST_SECRET = 'fixture-secret';
  try {
    const invoke = createSbxInvoker({ executable: process.execPath, home });
    const result = await invoke(
      [
        '-e',
        'console.log(JSON.stringify({secret: !!process.env.GRAVESHIFT_SBX_TEST_SECRET, ssh: !!process.env.SSH_AUTH_SOCK, home: process.env.HOME}))',
      ],
      3000,
    );
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ secret: false, ssh: false, home });
  } finally {
    if (previous === undefined) delete process.env.GRAVESHIFT_SBX_TEST_SECRET;
    else process.env.GRAVESHIFT_SBX_TEST_SECRET = previous;
    await rm(home, { recursive: true, force: true });
  }
});

test('bounds execution time and refuses excessive output', async () => {
  const home = await mkdtemp(join(tmpdir(), 'graveshift-sbx-home-'));
  try {
    const invoke = createSbxInvoker({ executable: process.execPath, home });
    const timeout = await invoke(['-e', 'await Bun.sleep(3000)'], 50);
    expect(timeout.timedOut).toBe(true);
    expect(timeout.exitCode).not.toBe(0);
    const output = await invoke(['-e', 'console.log("x".repeat(2097153))'], 3000);
    expect(output.exitCode).not.toBe(0);
    expect(Buffer.byteLength(output.stdout)).toBeLessThanOrEqual(2 * 1024 * 1024);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
