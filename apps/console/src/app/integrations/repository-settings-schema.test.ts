import { describe, expect, test } from 'bun:test';

import { repositorySettingsSchema } from './repository-settings-schema';

describe('repository issue settings', () => {
  test('public repositories require explicit confirmation for automatic issues', () => {
    expect(
      repositorySettingsSchema(false).safeParse({ autoIssues: true, confirmPublic: false }).success,
    ).toBe(false);
    expect(
      repositorySettingsSchema(false).safeParse({ autoIssues: true, confirmPublic: true }).success,
    ).toBe(true);
  });

  test('private repositories keep issue creation opt-in and need no public confirmation', () => {
    expect(
      repositorySettingsSchema(true).safeParse({ autoIssues: false, confirmPublic: false }).success,
    ).toBe(true);
    expect(
      repositorySettingsSchema(true).safeParse({ autoIssues: true, confirmPublic: false }).success,
    ).toBe(true);
  });
});
