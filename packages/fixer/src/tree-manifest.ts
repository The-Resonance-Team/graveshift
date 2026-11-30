import { createHash } from 'node:crypto';
import type { Patch } from '@graveshift/patch/schemas';

import type { SourceEntry } from './client';
import { FixerFault } from './faults';
import { blobHash, type SourceSnapshot } from './source';

export function treeManifest(entries: readonly SourceEntry[]): string {
  const paths = new Set<string>();
  const rows = entries.map(({ path, blobSha, mode }) => {
    if (paths.has(path))
      throw new FixerFault('CHECK_FAILED', 'repository tree has duplicate paths');
    paths.add(path);
    return { path, mode, blobSha };
  });
  rows.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

export function patchedTreeManifest(snapshot: SourceSnapshot, patch: Patch): string {
  treeManifest(snapshot.entries);
  const entries = new Map(snapshot.entries.map((entry) => [entry.path, entry]));
  for (const file of patch.files) {
    if (file.content === null) entries.delete(file.path);
    else
      entries.set(file.path, {
        path: file.path,
        blobSha: blobHash(file.content),
        mode: snapshot.files.find((base) => base.path === file.path)?.mode ?? '100644',
      });
  }
  return treeManifest([...entries.values()]);
}
