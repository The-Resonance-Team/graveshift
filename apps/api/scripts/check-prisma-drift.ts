// DB-free Prisma 8 contract artifact drift check. Re-emits the native contract
// and compares the committed artifacts and the migration-graph db ref.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface ContractArtifacts {
  readonly json: string;
  readonly dts: string;
}

/** Violations between the committed contract artifacts and a fresh emit. */
export function contractArtifactViolations(
  committed: ContractArtifacts,
  emitted: ContractArtifacts,
  refHash: string,
): string[] {
  const violations: string[] = [];
  if (committed.json !== emitted.json) violations.push('contract.json is out of date');
  if (committed.dts !== emitted.dts) violations.push('contract.d.ts is out of date');
  const hash = contractStorageHash(emitted.dts);
  if (hash === undefined) violations.push('emitted contract.d.ts has no storageHash');
  else if (hash !== refHash) {
    violations.push(`migration db ref (${refHash}) differs from emitted contract (${hash})`);
  }
  return violations;
}

/** Reads the storageHash recorded in an emitted contract.d.ts. */
export function contractStorageHash(dts: string): string | undefined {
  return /StorageHashBase<'([0-9a-f]+)'>/.exec(dts)?.[1];
}

/** Reads the hash of the migration graph's db ref. */
export function dbRefHash(refJson: string): string {
  const parsed = JSON.parse(refJson) as { hash?: unknown };
  if (typeof parsed.hash !== 'string') throw new Error('migration db ref has no hash');
  return parsed.hash;
}

export function emitContract(root: string) {
  return Bun.spawnSync(['bun', 'x', '--bun', '--no-install', 'prisma', 'contract', 'emit'], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

export function checkContractArtifacts(root: string): string[] {
  const jsonPath = join(root, 'src/prisma/contract.json');
  const dtsPath = join(root, 'src/prisma/contract.d.ts');
  const refPath = join(root, 'migrations/app/refs/db.json');
  const committed: ContractArtifacts = {
    json: readFileSync(jsonPath, 'utf8'),
    dts: readFileSync(dtsPath, 'utf8'),
  };
  const emittedResult = emitContract(root);
  if (emittedResult.exitCode !== 0) {
    return [`prisma contract emit failed: ${emittedResult.stderr.toString().trim()}`];
  }
  const emitted: ContractArtifacts = {
    json: readFileSync(jsonPath, 'utf8'),
    dts: readFileSync(dtsPath, 'utf8'),
  };
  if (committed.json !== emitted.json) {
    // Restore our copy before reporting drift.
    writeFileSync(jsonPath, committed.json);
  }
  if (committed.dts !== emitted.dts) {
    writeFileSync(dtsPath, committed.dts);
  }
  return contractArtifactViolations(committed, emitted, dbRefHash(readFileSync(refPath, 'utf8')));
}

if (import.meta.main) {
  const violations = checkContractArtifacts(dirname(import.meta.dir));
  if (violations.length > 0) {
    console.error('Prisma 8 contract drift check failed:');
    for (const violation of violations) process.stderr.write(`  - ${violation}\n`);
    process.exit(1);
  }
  process.stdout.write('Prisma 8 contract drift check passed.\n');
}
