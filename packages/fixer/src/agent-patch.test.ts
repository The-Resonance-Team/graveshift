import { createHash } from 'node:crypto';

import { EMPTY_BLOB_SHA } from '@graveshift/patch/schemas';
import { expect, test } from 'bun:test';

import { agentPatch } from './agent-patch';
import type { SourceSnapshot } from './source';

const blob = (content: string) =>
  createHash('sha1')
    .update(`blob ${Buffer.byteLength(content)}\0`)
    .update(content)
    .digest('hex');

function snapshot(): SourceSnapshot {
  const files = [
    { path: 'src/change.ts', content: 'before\n', mode: '100644' as const },
    { path: 'src/remove.ts', content: 'remove\n', mode: '100644' as const },
  ].map((file) => ({ ...file, blobSha: blob(file.content) }));
  return {
    repo: 'owner/repo',
    baseBranch: 'main',
    baseSha: 'a'.repeat(40),
    treeSha: 'tree',
    files,
    entries: files.map((file) => ({
      path: file.path,
      blobSha: file.blobSha,
      mode: file.mode,
      size: Buffer.byteLength(file.content),
    })),
    rules: {
      allowedPaths: ['src/**'],
      forbiddenPaths: [],
      maxFilesChanged: 5,
      maxLinesChanged: 100,
    },
  };
}

test('turns agent edits into a patch bound to the source snapshot', () => {
  const source = snapshot();
  const result = agentPatch(source, [
    { path: 'src/change.ts', content: 'after\n', mode: '100644' },
    { path: 'src/new.ts', content: 'new\n', mode: '100644' },
  ]);
  expect(result.baseSha).toBe(source.baseSha);
  expect(result.files).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: 'src/change.ts',
        content: 'after\n',
        baseBlobSha: blob('before\n'),
      }),
      expect.objectContaining({ path: 'src/remove.ts', content: null, baseBlobSha: null }),
      expect.objectContaining({
        path: 'src/new.ts',
        content: 'new\n',
        baseBlobSha: EMPTY_BLOB_SHA,
      }),
    ]),
  );
  expect(result.files).toHaveLength(3);
});

test('rejects duplicate paths in the returned agent workspace', () => {
  expect(() =>
    agentPatch(snapshot(), [
      { path: 'src/change.ts', content: 'first\n', mode: '100644' },
      { path: 'src/change.ts', content: 'second\n', mode: '100644' },
      { path: 'src/remove.ts', content: 'remove\n', mode: '100644' },
    ]),
  ).toThrow();
});

test('rejects canonically equivalent Unicode paths in the agent workspace', () => {
  expect(() =>
    agentPatch(snapshot(), [
      { path: 'src/change.ts', content: 'before\n', mode: '100644' },
      { path: 'src/remove.ts', content: 'remove\n', mode: '100644' },
      { path: 'src/é.ts', content: 'one\n', mode: '100644' },
      { path: 'src/e\u0301.ts', content: 'two\n', mode: '100644' },
    ]),
  ).toThrow();
});

test('rejects a Unicode-normalized descendant of an excluded repository entry', () => {
  const source = snapshot();
  const protectedSource: SourceSnapshot = {
    ...source,
    entries: [
      ...source.entries,
      { path: 'src/é', blobSha: 'b'.repeat(40), mode: '120000', size: 1 },
    ],
    rules: { ...source.rules, forbiddenPaths: ['src/é'] },
  };
  expect(() =>
    agentPatch(protectedSource, [
      { path: 'src/change.ts', content: 'before\n', mode: '100644' },
      { path: 'src/remove.ts', content: 'remove\n', mode: '100644' },
      { path: 'src/e\u0301/file.ts', content: 'new\n', mode: '100644' },
    ]),
  ).toThrow();
});

test('rejects file mode changes the patch format cannot represent', () => {
  expect(() =>
    agentPatch(snapshot(), [
      { path: 'src/change.ts', content: 'after\n', mode: '100755' },
      { path: 'src/remove.ts', content: 'remove\n', mode: '100644' },
    ]),
  ).toThrow();
});

test('rejects binary content from an agent workspace', () => {
  expect(() =>
    agentPatch(snapshot(), [
      { path: 'src/change.ts', content: 'binary\0data', mode: '100644' },
      { path: 'src/remove.ts', content: 'remove\n', mode: '100644' },
    ]),
  ).toThrow();
});

test('rejects agent workspace content beyond the source byte limit', () => {
  expect(() =>
    agentPatch(snapshot(), [
      { path: 'src/change.ts', content: 'x'.repeat(1024 * 1024 + 1), mode: '100644' },
      { path: 'src/remove.ts', content: 'remove\n', mode: '100644' },
    ]),
  ).toThrow();
});
