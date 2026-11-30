import { describe, expect, test } from 'bun:test';

import type { AccountProfile } from '../account-schema';
import { createdOrganizationId, onboardingResponse } from './onboarding-cache';

const profile: AccountProfile = {
  id: 'account-1',
  email: 'qa@example.test',
  mustChangePassword: false,
  organizations: [{ orgId: 'org-1', role: 'owner' }],
};

describe('onboarding response contract', () => {
  test('wraps the Account profile and exposes the created Organization id', () => {
    const response = onboardingResponse(profile);
    expect(response).toEqual({ account: profile });
    expect(createdOrganizationId(response)).toBe('org-1');
  });

  test('never falls back to the Account id when no Organization exists', () => {
    expect(
      createdOrganizationId(onboardingResponse({ ...profile, organizations: [] })),
    ).toBeUndefined();
  });
});
