import { describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { TEST_ROOT_ENV } from '../../test/fakes/auth-test-config';

const sourcePath = (path: string) => JSON.stringify(fileURLToPath(new URL(path, import.meta.url)));
const program = [
  "import 'reflect-metadata';",
  "import { Test } from '@nestjs/testing';",
  'const { AppModule } = await import(' + sourcePath('../app.module') + ');',
  'const { bootConfig } = await import(' + sourcePath('./boot.config') + ');',
  'const { authConfig } = await import(' + sourcePath('../auth/auth.config') + ');',
  'const { daemonReadConfig } = await import(' + sourcePath('../api/daemon/read.config') + ');',
  'const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();',
  'try {',
  '  const boot = moduleRef.get(bootConfig.KEY);',
  '  const auth = moduleRef.get(authConfig.KEY);',
  '  const read = moduleRef.get(daemonReadConfig.KEY);',
  '  console.log(JSON.stringify({',
  '    eventRateLimit: auth.eventRateLimit,',
  '    eventRateType: typeof auth.eventRateLimit,',
  '    sameAuth: boot.auth === auth,',
  '    bootFrozen: Object.isFrozen(boot),',
  '    authFrozen: Object.isFrozen(auth),',
  '    natsEnabled: boot.natsUrl !== undefined,',
  '    rootAdminEnabled: boot.rootAdmin !== undefined,',
  '    daemonBaseUrl: read.baseUrl,',
  '    daemonTokenMatches: read.token === boot.daemonInternalToken,',
  '  }));',
  '} finally { await moduleRef.close(); }',
].join('\n');

async function bootWithEnv(change: Record<string, string | undefined> = {}) {
  const child = Bun.spawn(
    [
      process.execPath,
      '--tsconfig-override',
      fileURLToPath(new URL('../../tsconfig.json', import.meta.url)),
      '-e',
      program,
    ],
    {
      cwd: fileURLToPath(new URL('../../', import.meta.url)),
      env: {
        PATH: process.env.PATH ?? '',
        NODE_ENV: 'test',
        ...TEST_ROOT_ENV,
        GRAVESHIFT_CONFIG_PATH: fileURLToPath(
          new URL('../../../../graveshift.config.yaml', import.meta.url),
        ),
        GRAVESHIFT_EVENT_RATE_LIMIT: '',
        ...change,
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  const [code, output, error] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code, output, error };
}

describe('root configuration startup', () => {
  test('empty numeric settings reach the root default through every real provider', async () => {
    const result = await bootWithEnv();
    expect(result.code, result.error).toBe(0);
    expect(JSON.parse(result.output)).toEqual({
      eventRateLimit: 60,
      eventRateType: 'number',
      sameAuth: true,
      bootFrozen: true,
      authFrozen: true,
      natsEnabled: false,
      rootAdminEnabled: false,
      daemonBaseUrl: 'http://127.0.0.1:2602',
      daemonTokenMatches: true,
    });
  });

  test.each([
    ['DATABASE_URL', undefined],
    ['GRAVESHIFT_OAUTH_JWT_SECRET', undefined],
    ['GRAVESHIFT_DAEMON_INTERNAL_TOKEN', undefined],
    ['GRAVESHIFT_DAEMON_INTERNAL_TOKEN', ''],
    ['GRAVESHIFT_DAEMON_READ_URL', 'ftp://127.0.0.1:2602'],
  ])('invalid startup setting %s (%#) fails in the root schema', async (key, value) => {
    const result = await bootWithEnv({ [key]: value });
    expect(result.code).not.toBe(0);
    expect(result.error).toContain('Config validation error');
    expect(result.error).toContain(key);
    expect(result.output).toBe('');
  });
});
