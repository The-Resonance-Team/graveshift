import { access, rm } from 'node:fs/promises';

import { expect, test } from 'bun:test';

import { prepareSource } from './source';
import { gitBlob, gitRunner, sourceClient } from './source.test-helpers';
import { repo, TEST_BASE_SHA } from './test-helpers';
import { verifyPatch } from './verify';

test('withholds a receipt when workspace cleanup cannot be finalized', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  let finalized = false;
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
      openSession: async () => ({
        run: gitRunner,
        close: async () => {},
        finalize: async () => {
          finalized = true;
          throw new Error('journal not released');
        },
      }),
    }),
  ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
  expect(finalized).toBe(true);
});

test('keeps the workspace for recovery when sandbox deletion is unconfirmed', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  let root = '';
  try {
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
          return {
            run: gitRunner,
            close: async () => {
              throw new Error('deletion unconfirmed');
            },
          };
        },
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    await access(root);
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
});
