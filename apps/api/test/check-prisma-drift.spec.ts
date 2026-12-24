import { describe, expect, test } from 'bun:test';
import { dirname } from 'node:path';

import { checkContractArtifacts, contractArtifactViolations } from '../scripts/check-prisma-drift';

const root = dirname(import.meta.dir);

describe('Prisma 8 contract drift check', () => {
  test('committed contract artifacts match the source and db ref', () => {
    expect(checkContractArtifacts(root)).toEqual([]);
  });

  test('fails when emitted contract.d.ts differs from the committed copy', () => {
    const hash = 'abc';
    const committed = { json: '{}', dts: `export type StorageHash = StorageHashBase<'${hash}'>;` };
    expect(
      contractArtifactViolations(committed, { ...committed, dts: 'export type Other = 1;' }, hash),
    ).toEqual(['contract.d.ts is out of date', 'emitted contract.d.ts has no storageHash']);
  });
});
