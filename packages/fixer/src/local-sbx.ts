import { join } from 'node:path';

import { z } from 'zod';

import { FixerFault } from './faults';
import type { LocalSandboxClient } from './local-sandbox';
import type { CommandResult } from './sandbox';

export type SbxInvoke = (argv: readonly string[], timeoutMs: number) => Promise<CommandResult>;

const SHELL_KIT =
  'docker.io/sbx/shell@sha256:c7879526bf4198df93ba9adcd000225592d161bc831f310989adb00aaa267ff0';
const ShellKit = z
  .object({
    schemaVersion: z.literal('3'),
    kind: z.literal('sandbox'),
    name: z.literal('shell'),
    displayName: z.string().optional(),
    description: z.string().optional(),
    sourceURL: z.string().optional(),
    licenses: z.array(z.string()).optional(),
    sandbox: z
      .object({
        image: z.literal(SHELL_KIT),
        entrypoint: z.tuple([z.literal('bash')]),
        command: z
          .object({
            default: z.tuple([
              z.literal('-c'),
              z.literal('exec "$@"'),
              z.literal('bash'),
              z.literal('bash'),
              z.literal('-l'),
            ]),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

export function createSbxClient(invoke: SbxInvoke): LocalSandboxClient {
  async function exists(name: string): Promise<boolean> {
    try {
      const result = await invoke(['--no-input', 'ls', '--format', 'json'], 10_000);
      if (
        result.timedOut ||
        result.exitCode !== 0 ||
        Buffer.byteLength(result.stdout) > 2_097_152
      ) {
        throw new Error('invalid sandbox list');
      }
      const sandboxes = z
        .array(z.object({ name: z.string().min(1) }))
        .parse(JSON.parse(result.stdout));
      return sandboxes.some((sandbox) => sandbox.name === name);
    } catch {
      throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox status unavailable');
    }
  }
  return {
    create: async (name, root, timeoutMs) => {
      const start = performance.now();
      try {
        const settings = await invoke(
          ['--no-input', 'settings', 'get', 'kit.shortcuts.shell', '--json'],
          Math.min(timeoutMs, 3000),
        );
        if (
          settings.timedOut ||
          settings.exitCode !== 0 ||
          Buffer.byteLength(settings.stdout) > 16_384
        ) {
          throw new Error('invalid sandbox kit setting');
        }
        z.object({ value: z.literal('') }).parse(JSON.parse(settings.stdout));
      } catch {
        throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox kit setting is unavailable');
      }
      let remaining = Math.floor(timeoutMs - (performance.now() - start));
      if (remaining < 1) throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox creation timed out');
      try {
        const kit = await invoke(
          ['--no-input', 'kit', 'inspect', SHELL_KIT, '--resolved', '--format', 'json'],
          Math.min(remaining, 10_000),
        );
        if (kit.timedOut || kit.exitCode !== 0 || Buffer.byteLength(kit.stdout) > 65_536) {
          throw new Error('invalid sandbox kit');
        }
        ShellKit.parse(JSON.parse(kit.stdout));
      } catch {
        throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox kit is not qualified');
      }
      remaining = Math.floor(timeoutMs - (performance.now() - start));
      if (remaining < 1) throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox creation timed out');
      const result = await invoke(
        [
          '--no-input',
          'create',
          '--no-progress',
          '--name',
          name,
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
          '--pull',
          'never',
          SHELL_KIT,
          root,
        ],
        remaining,
      );
      if (result.timedOut || result.exitCode !== 0) {
        throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox creation failed');
      }
    },
    remove: async (name) => {
      const result = await invoke(['--no-input', 'rm', '--force', name], 10_000);
      if ((result.timedOut || result.exitCode !== 0) && (await exists(name))) {
        throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox removal unavailable');
      }
    },
    exists,
    exec: async (name, request) =>
      invoke(
        [
          '--no-input',
          'exec',
          '--workdir',
          request.cwd,
          name,
          '/usr/bin/env',
          '-i',
          '--',
          'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
          `HOME=${join(request.root, 'home')}`,
          `TMPDIR=${join(request.root, 'tmp')}`,
          'LANG=C.UTF-8',
          'CI=1',
          'GIT_CONFIG_NOSYSTEM=1',
          'GIT_CONFIG_GLOBAL=/dev/null',
          'GIT_CONFIG_SYSTEM=/dev/null',
          'GIT_TERMINAL_PROMPT=0',
          'GIT_CONFIG_COUNT=3',
          'GIT_CONFIG_KEY_0=core.hooksPath',
          'GIT_CONFIG_VALUE_0=/dev/null',
          'GIT_CONFIG_KEY_1=core.fsmonitor',
          'GIT_CONFIG_VALUE_1=false',
          'GIT_CONFIG_KEY_2=protocol.allow',
          'GIT_CONFIG_VALUE_2=never',
          ...request.argv,
        ],
        request.timeoutMs,
      ),
  };
}
