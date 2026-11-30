import { expect, test } from 'bun:test';

import { createSbxClient } from './local-sbx';

test('local sandbox creation requests deny-all with shared skills and MCP disabled', async () => {
  const calls: string[][] = [];
  const client = createSbxClient(async (args) => {
    calls.push([...args]);
    return {
      exitCode: 0,
      stdout: args.includes('settings') ? '{"value":""}' : '',
      timedOut: false,
    };
  });

  await client.create('graveshift-123', '/private/work', 1000);
  expect(calls).toEqual([
    ['--no-input', 'settings', 'get', 'kit.shortcuts.shell', '--json'],
    [
      '--no-input',
      'create',
      '--no-progress',
      '--name',
      'graveshift-123',
      '--skills',
      'off',
      '--static-mcp',
      'none',
      '--deny-network',
      '**',
      '--memory',
      '2g',
      '--cpus',
      '2',
      'shell',
      '/private/work',
    ],
  ]);
});

test('only a valid sandbox list can confirm absence', async () => {
  const outputs = ['[{"name":"graveshift-123","status":"running"}]', '[]', '{"unexpected":true}'];
  const client = createSbxClient(async () => ({
    exitCode: 0,
    stdout: outputs.shift() ?? '',
    timedOut: false,
  }));
  expect(await client.exists('graveshift-123')).toBe(true);
  expect(await client.exists('graveshift-123')).toBe(false);
  await expect(client.exists('graveshift-123')).rejects.toMatchObject({
    code: 'SANDBOX_UNAVAILABLE',
  });
});

test('sandbox commands do not inherit request secrets or execute through a shell', async () => {
  let argumentsSent: readonly string[] = [];
  const client = createSbxClient(async (args) => {
    argumentsSent = args;
    return { exitCode: 0, stdout: 'ok', timedOut: false };
  });
  const result = await client.exec('graveshift-123', {
    argv: ['printf', '%s', 'a; touch /not-a-command'],
    root: '/private/workspace',
    cwd: '/private/workspace/work',
    env: { HOME: '/host/home', API_KEY: 'private-test-secret' },
    timeoutMs: 1000,
    noNetwork: true,
  });
  expect(result.stdout).toBe('ok');
  expect(argumentsSent).not.toContain('private-test-secret');
  expect(argumentsSent).not.toContain('/host/home');
  expect(argumentsSent).toContain('HOME=/private/workspace/home');
  expect(argumentsSent.slice(-3)).toEqual(['printf', '%s', 'a; touch /not-a-command']);
});

test('a failed remove is idempotent only when a valid list confirms absence', async () => {
  let listing = '[]';
  const client = createSbxClient(async (args) =>
    args.includes('rm')
      ? { exitCode: 125, stdout: '', timedOut: false }
      : { exitCode: 0, stdout: listing, timedOut: false },
  );
  await expect(client.remove('graveshift-123')).resolves.toBeUndefined();
  listing = '[{"name":"graveshift-123"}]';
  await expect(client.remove('graveshift-123')).rejects.toMatchObject({
    code: 'SANDBOX_UNAVAILABLE',
  });
  listing = 'bad json';
  await expect(client.remove('graveshift-123')).rejects.toMatchObject({
    code: 'SANDBOX_UNAVAILABLE',
  });
});

test('a configured shell kit shortcut blocks sandbox creation', async () => {
  let created = false;
  const client = createSbxClient(async (args) => {
    if (args.includes('create')) created = true;
    return { exitCode: 0, stdout: '{"value":"example/unknown-kit:latest"}', timedOut: false };
  });
  await expect(client.create('graveshift-123', '/private/work', 1000)).rejects.toMatchObject({
    code: 'SANDBOX_UNAVAILABLE',
  });
  expect(created).toBe(false);
});
