import { lstat, realpath, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute } from 'node:path';

export async function removeSandboxWorkspace(
  workspace: { readonly path: string; readonly device: number; readonly inode: number },
  base: string,
): Promise<void> {
  const directory = await realpath(base);
  if (
    !isAbsolute(workspace.path) ||
    dirname(workspace.path) !== directory ||
    !/^fixer-[a-zA-Z0-9_-]{1,80}$/.test(basename(workspace.path))
  )
    throw new Error('workspace is outside the disposable directory');
  let info;
  try {
    info = await lstat(workspace.path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
  if (
    !info.isDirectory() ||
    info.dev !== workspace.device ||
    info.ino !== workspace.inode ||
    (await realpath(workspace.path)) !== workspace.path
  )
    throw new Error('workspace identity changed');
  await rm(workspace.path, { recursive: true, force: true });
}
