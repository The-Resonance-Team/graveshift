import { mkdtemp, mkdir, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { createLocalAdmission } from './local-journal';
import { PreAdmissionFailure } from './verification-session';

test('a journal close failure remains uncertain after synchronization', async () => {
  const state = await mkdtemp(join(tmpdir(), 'graveshift-journal-'));
  const journal = join(state, 'active.json');
  try {
    await expect(
      createLocalAdmission(state, journal, { value: 'recorded' }, async (path, flags, mode) => {
        const file = await open(path, flags, mode);
        const close = file.close.bind(file);
        Object.defineProperty(file, 'close', {
          value: async () => {
            await close();
            throw new Error('close failed');
          },
        });
        return file;
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    await expect(Bun.file(journal).exists()).resolves.toBe(true);
  } finally {
    await rm(state, { recursive: true, force: true });
  }
});

test('a journal creation collision is a pre-admission failure', async () => {
  const state = await mkdtemp(join(tmpdir(), 'graveshift-journal-'));
  try {
    await mkdir(join(state, 'active.json'));
    await expect(
      createLocalAdmission(state, join(state, 'active.json'), {}),
    ).rejects.toBeInstanceOf(PreAdmissionFailure);
  } finally {
    await rm(state, { recursive: true, force: true });
  }
});
