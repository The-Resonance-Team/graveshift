import { diffStats, guardPatch, pathKey } from '@graveshift/patch/guard';
import { EMPTY_BLOB_SHA } from '@graveshift/patch/schemas';
import type { Patch, PatchFile } from '@graveshift/patch/schemas';

import { FixerFault } from './faults';
import { safeSourcePath, SOURCE_LIMITS, validatePatchTargets, validateSnapshot } from './source';
import type { SourceSnapshot } from './source';

export interface AgentFile {
  readonly path: string;
  readonly content: string;
  readonly mode: '100644' | '100755';
}

// The caller supplies a complete, bounded file listing after the sandbox stops.
// This only proposes a patch; independent verification still issues the receipt.
export function agentPatch(snapshot: SourceSnapshot, files: readonly AgentFile[]): Patch {
  validateSnapshot(snapshot);
  if (
    files.length > SOURCE_LIMITS.maxFiles ||
    files.reduce((total, file) => total + Buffer.byteLength(file.content), 0) >
      SOURCE_LIMITS.maxBytes
  ) {
    throw new FixerFault('CHECK_FAILED', 'agent workspace exceeds source limits');
  }
  const paths = new Set<string>();
  for (const file of files) {
    const key = pathKey(file.path);
    if (
      !safeSourcePath(file.path) ||
      [...paths].some(
        (other) => other === key || other.startsWith(`${key}/`) || key.startsWith(`${other}/`),
      ) ||
      snapshot.entries.some((entry) => {
        const other = pathKey(entry.path);
        return (
          entry.path !== file.path &&
          (other === key || other.startsWith(`${key}/`) || key.startsWith(`${other}/`))
        );
      })
    ) {
      throw new FixerFault('CHECK_FAILED', 'agent workspace has unsafe or duplicate paths');
    }
    if (file.content.includes('\0')) {
      throw new FixerFault('CHECK_FAILED', 'agent workspace has binary content');
    }
    paths.add(key);
    const base = snapshot.files.find((entry) => entry.path === file.path);
    if (file.mode !== (base?.mode ?? '100644')) {
      throw new FixerFault('CHECK_FAILED', 'agent workspace has an unsupported file mode');
    }
  }
  const output = new Map(files.map((file) => [file.path, file]));
  const changes: PatchFile[] = [];
  for (const base of snapshot.files) {
    const file = output.get(base.path);
    if (file === undefined) {
      changes.push({ path: base.path, content: null, baseBlobSha: null, linesChanged: 0 });
    } else if (file.content !== base.content) {
      changes.push({
        path: file.path,
        content: file.content,
        baseBlobSha: base.blobSha,
        linesChanged: diffStats(base.content, file.content),
      });
    }
  }
  for (const file of files) {
    if (!snapshot.files.some((base) => base.path === file.path)) {
      changes.push({
        path: file.path,
        content: file.content,
        baseBlobSha: EMPTY_BLOB_SHA,
        linesChanged: diffStats(null, file.content),
      });
    }
  }
  const patch = { baseSha: snapshot.baseSha, files: changes };
  guardPatch(patch, snapshot.rules);
  validatePatchTargets(snapshot, patch);
  return patch;
}
