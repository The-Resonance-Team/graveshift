import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { openLocalSandbox } from './local-sandbox';
import { prepareSource } from './source';
import { gitBlob, sourceClient } from './source.test-helpers';
import { repo, TEST_BASE_SHA } from './test-helpers';
import { PreAdmissionFailure } from './verification-session';
import { verifyPatch } from './verify';

test('verification removes a workspace when admission is already occupied', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  const occupied = await mkdtemp(join(tmpdir(), 'graveshift-occupied-'));
  let root = '';
  try {
    await writeFile(join(occupied, 'active.json'), 'occupied');
    await expect(
      verifyPatch({
        snapshot,
        patch: {
          baseSha: TEST_BASE_SHA,
          files: [
            {
              path: 'src/app.ts',
              content: 'after\n',
              linesChanged: 1,
              baseBlobSha: gitBlob('const price = null;\n'),
            },
          ],
        },
        commands: [['git', 'diff', '--check']],
        timeoutMs: 10_000,
        openSession: async (workspace) => {
          root = workspace.root;
          return openLocalSandbox({
            ...workspace,
            state: occupied,
            client: {
              create: async () => {
                throw new Error('must not start');
              },
              remove: async () => {},
              exists: async () => false,
              exec: async () => {
                throw new Error('must not run');
              },
            },
          });
        },
      }),
    ).rejects.toBeInstanceOf(PreAdmissionFailure);
    await expect(access(root)).rejects.toThrow();
  } finally {
    await rm(occupied, { recursive: true, force: true });
    if (root) await rm(root, { recursive: true, force: true });
  }
});
