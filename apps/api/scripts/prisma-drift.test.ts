import { describe, expect, test } from 'bun:test';

import {
  contractArtifactViolations,
  contractStorageHash,
  dbRefHash,
  type ContractArtifacts,
} from './check-prisma-drift';

const hash = 'a41ddd8e2107a6fc1e22204b6073d95f1b79f8dc89adc801d6e506db29248c39';
const json = '{}';
const dts = `export type StorageHash = StorageHashBase<'${hash}'>;`;
const artifacts: ContractArtifacts = { json, dts };

describe('Prisma 8 contract drift check', () => {
  test('accepts identical artifacts matching the db ref', () => {
    expect(contractArtifactViolations(artifacts, artifacts, hash)).toEqual([]);
  });

  test('detects contract.json drift', () => {
    expect(
      contractArtifactViolations(artifacts, { ...artifacts, json: '{"other":true}' }, hash),
    ).toEqual(['contract.json is out of date']);
  });

  test('detects contract.d.ts drift', () => {
    expect(
      contractArtifactViolations(artifacts, { ...artifacts, dts: 'export type Other = 1;' }, hash),
    ).toEqual(['contract.d.ts is out of date', 'emitted contract.d.ts has no storageHash']);
  });

  test('detects db ref mismatch', () => {
    expect(contractArtifactViolations(artifacts, artifacts, 'different')).toEqual([
      'migration db ref (different) differs from emitted contract (' + hash + ')',
    ]);
  });

  test('reads storageHash and db ref hash', () => {
    expect(contractStorageHash(dts)).toBe(hash);
    expect(contractStorageHash('{}')).toBeUndefined();
    expect(dbRefHash(JSON.stringify({ hash }))).toBe(hash);
  });
});
