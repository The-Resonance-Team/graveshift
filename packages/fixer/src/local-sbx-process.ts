import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';

import { FixerFault } from './faults';
import type { SbxInvoke } from './local-sbx';

const MAX_OUTPUT = 2 * 1024 * 1024;

export function createSbxInvoker(options: {
  readonly executable: string;
  readonly home: string;
}): SbxInvoke {
  if (!isAbsolute(options.executable) || !isAbsolute(options.home)) {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox executable or home is invalid');
  }
  return (argv, timeoutMs) => {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
      throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox command timeout is invalid');
    }
    return new Promise((resolve, reject) => {
      const child = spawn(options.executable, [...argv], {
        env: {
          HOME: options.home,
          PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
          LANG: 'C.UTF-8',
        },
        detached: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const chunks: Buffer[] = [];
      let bytes = 0;
      let timedOut = false;
      const stop = () => {
        if (child.pid !== undefined) {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            // The process group may already have exited.
          }
        }
      };
      const timer = setTimeout(() => {
        timedOut = true;
        stop();
      }, timeoutMs);
      child.stdout.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_OUTPUT) stop();
        else chunks.push(chunk);
      });
      child.once('error', () => {
        clearTimeout(timer);
        stop();
        reject(new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox command could not start'));
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        stop();
        resolve({
          exitCode: bytes > MAX_OUTPUT ? 1 : (code ?? 1),
          stdout: Buffer.concat(chunks).toString('utf8'),
          timedOut,
        });
      });
    });
  };
}
