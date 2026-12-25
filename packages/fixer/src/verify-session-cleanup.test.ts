import { access, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { openLocalSandbox } from './local-sandbox';
import { prepareSource } from './source';
import { gitBlob, gitRunner, sourceClient } from './source.test-helpers';
import { repo, TEST_BASE_SHA } from './test-helpers';
import { PreAdmissionFailure } from './verification-session';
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

test('removes the workspace when local admission fails before sandbox creation', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  let root = '';
  let created = false;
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
          return openLocalSandbox({
            ...workspace,
            state: join(root, 'state'),
            client: {
              create: async () => {
                created = true;
              },
              remove: async () => {},
              exists: async () => false,
              exec: async () => {
                throw new Error('sandbox must not run');
              },
            },
          });
        },
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(created).toBe(false);
    await expect(access(root)).rejects.toThrow();
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
});

test('a pre-admission error from an active sandbox does not authorize workspace deletion', async () => {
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
            run: async () => {
              throw new PreAdmissionFailure('unexpected');
            },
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

test('a late sandbox cannot be released by deleting its workspace during opening', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  const opened = Promise.withResolvers<{
    run: typeof gitRunner;
    close: () => Promise<void>;
    finalize: () => Promise<void>;
  }>();
  const finalized = Promise.withResolvers<void>();
  let root = '';
  try {
    const result = verifyPatch({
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
      timeoutMs: 20,
      openSession: (workspace) => {
        root = workspace.root;
        return opened.promise;
      },
    });
    await expect(result).rejects.toMatchObject({ code: 'CHECK_FAILED' });
    await access(root);
    opened.resolve({
      run: gitRunner,
      close: async () => {
        throw new Error('deletion unconfirmed');
      },
      finalize: async () => finalized.resolve(),
    });
    await expect(Promise.race([finalized.promise, Bun.sleep(50).then(() => false)])).resolves.toBe(
      false,
    );
    await access(root);
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
});

test('an opener that never returns preserves the workspace for possible sandbox recovery', async () => {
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
        timeoutMs: 20,
        openSession: (workspace) => {
          root = workspace.root;
          return new Promise(() => {});
        },
      }),
    ).rejects.toMatchObject({ code: 'CHECK_FAILED' });
    await access(root);
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
});
