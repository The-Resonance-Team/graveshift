import { describe, expect, test } from 'bun:test';

import { isPublicPath, safeNextPath } from './auth-routes';

describe('console route gate', () => {
  test('keeps home and authentication pages public', () => {
    expect(isPublicPath('/')).toBe(true);
    expect(isPublicPath('/sign-in')).toBe(true);
    expect(isPublicPath('/register/-flow')).toBe(true);
  });

  test('keeps workspace routes and lookalike paths private', () => {
    expect(isPublicPath('/overview')).toBe(false);
    expect(isPublicPath('/onboarding')).toBe(false);
    expect(isPublicPath('/sign-in-evil')).toBe(false);
  });

  test('accepts only local return paths', () => {
    expect(safeNextPath('/integrations?projectId=12')).toBe('/integrations?projectId=12');
    expect(safeNextPath('//foreign.example')).toBeNull();
    expect(safeNextPath('https://foreign.example')).toBeNull();
    expect(safeNextPath('/sign-in')).toBeNull();
  });
});
