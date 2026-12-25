import { access, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { prepareSource } from './source';
import { gitBlob, gitRunner, sourceClient } from './source.test-helpers';
import { repo, TEST_BASE_SHA } from './test-helpers';
import { verifyPatch } from './verify';

test('withholds verification when the sandbox cannot confirm its deletion', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  let closed = false;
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
              closed = true;
              throw new Error('deletion unconfirmed');
            },
          };
        },
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(closed).toBe(true);
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
});

test('does not issue a receipt until the session has closed', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  const closing = Promise.withResolvers<void>();
  const allowClose = Promise.withResolvers<void>();
  let finished = false;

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
    timeoutMs: 10_000,
    openSession: async () => ({
      run: gitRunner,
      close: async () => {
        closing.resolve();
        await allowClose.promise;
      },
    }),
  }).then((verified) => {
    finished = true;
    return verified;
  });
  await closing.promise;
  expect(finished).toBe(false);
  allowClose.resolve();
  expect((await result).checks).toHaveLength(1);
});

test('fails closed when sandbox cleanup never confirms deletion', async () => {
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
        cleanupTimeoutMs: 25,
        openSession: async (workspace) => {
          root = workspace.root;
          return { run: gitRunner, close: () => new Promise<void>(() => {}) };
        },
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
});

test('a session that opens after the deadline is closed without a receipt', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  const opened = Promise.withResolvers<{ run: typeof gitRunner; close: () => Promise<void> }>();
  const closed = Promise.withResolvers<void>();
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
      timeoutMs: 100,
      openSession: (workspace) => {
        root = workspace.root;
        return opened.promise;
      },
    });
    await expect(result).rejects.toMatchObject({ code: 'CHECK_FAILED' });
    await access(root);
    opened.resolve({
      run: gitRunner,
      close: async () => closed.resolve(),
    });
    await closed.promise;
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
});

test('closes the session when a verification check fails', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  let closed = false;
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
      commands: [['fixture-check']],
      timeoutMs: 10_000,
      openSession: async () => ({
        run: async (request) =>
          request.argv[0] === 'git'
            ? gitRunner(request)
            : { exitCode: 1, stdout: '', timedOut: false },
        close: async () => {
          closed = true;
        },
      }),
    }),
  ).rejects.toMatchObject({ code: 'CHECK_FAILED' });
  expect(closed).toBe(true);
});

test('closes the session when a command does not return before the deadline', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
  let closed = false;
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
      timeoutMs: 100,
      openSession: async () => ({
        run: () => new Promise(() => {}),
        close: async () => {
          closed = true;
        },
      }),
    }),
  ).rejects.toMatchObject({ code: 'CHECK_FAILED' });
  expect(closed).toBe(true);
});

test('rejects workspace changes that occur during session cleanup', async () => {
  const { client } = sourceClient();
  const snapshot = await prepareSource(repo, client, TEST_BASE_SHA);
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
      openSession: async ({ cwd }) => ({
        run: gitRunner,
        close: () => writeFile(join(cwd, 'src/app.ts'), 'tampered\n'),
      }),
    }),
  ).rejects.toMatchObject({ code: 'CHECK_FAILED' });
});
