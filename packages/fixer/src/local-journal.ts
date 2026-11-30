import { open } from 'node:fs/promises';

import { FixerFault } from './faults';
import { PreAdmissionFailure } from './verification-session';

export async function syncDirectory(path: string): Promise<void> {
  const directory = await open(path, 'r');
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

export async function createLocalAdmission(
  state: string,
  path: string,
  value: unknown,
): Promise<void> {
  let file;
  try {
    file = await open(path, 'wx', 0o600);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      throw new PreAdmissionFailure('sandbox admission is already occupied');
    }
    throw new PreAdmissionFailure('sandbox journal could not be created');
  }
  try {
    await writeAndSync(file, state, JSON.stringify(value));
  } catch {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox admission is uncertain');
  } finally {
    await file.close();
  }
}

async function writeAndSync(
  file: Awaited<ReturnType<typeof open>>,
  state: string,
  content: string,
) {
  await file.writeFile(content);
  await file.sync();
  await syncDirectory(state);
}

export async function writeLocalJournal(
  state: string,
  path: string,
  content: string,
): Promise<void> {
  let file;
  try {
    file = await open(path, 'wx', 0o600);
  } catch {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox journal could not be created');
  }
  try {
    await writeAndSync(file, state, content);
  } catch {
    throw new FixerFault('SANDBOX_UNAVAILABLE', 'sandbox journal write is uncertain');
  } finally {
    await file.close();
  }
}
