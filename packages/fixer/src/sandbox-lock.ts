import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';

import { dlopen, FFIType } from 'bun:ffi';

import { FixerFault } from './faults';

export async function withSandboxLock<T>(state: string, run: () => Promise<T>): Promise<T> {
  if (process.platform !== 'darwin' && process.platform !== 'linux') {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox locking is unavailable');
  }
  const file = await open(
    join(state, 'cleanup.lock'),
    constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
    0o600,
  );
  let lib:
    | ReturnType<
        typeof dlopen<{
          flock: { args: [typeof FFIType.i32, typeof FFIType.i32]; returns: typeof FFIType.i32 };
        }>
      >
    | undefined;
  let locked = false;
  try {
    const info = await file.stat();
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      (info.mode & 0o077) !== 0 ||
      (typeof process.getuid === 'function' && info.uid !== process.getuid())
    )
      throw new Error('unsafe sandbox lock');
    lib = dlopen(process.platform === 'darwin' ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6', {
      flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    });
    if (lib.symbols.flock(file.fd, 6) !== 0) throw new Error('sandbox lock is held');
    locked = true;
    return await run();
  } finally {
    if (locked && lib) lib.symbols.flock(file.fd, 8);
    lib?.close();
    await file.close();
  }
}
