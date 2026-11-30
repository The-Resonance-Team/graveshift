import { describe, expect, test } from 'bun:test';

import { onboardingSchema, onboardingSteps, type OnboardingValues } from './onboarding-schema';

function values(overrides: Partial<OnboardingValues> = {}): OnboardingValues {
  return {
    activeStep: 0,
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    organizationMode: 'create',
    organizationId: '',
    organizationName: 'Ops',
    organizationSlug: 'ops',
    projectMode: 'existing',
    projectId: '42',
    projectName: '',
    projectSlug: '',
    repositoryMode: 'connect',
    installationId: '12345',
    fullName: 'owner/repo',
    service: 'api',
    ...overrides,
  };
}

describe('onboarding step validation', () => {
  test('validates only the active step', () => {
    const organization = onboardingSchema(false).safeParse(
      values({ activeStep: 0, organizationName: '', organizationSlug: 'Bad Slug' }),
    );
    expect(organization.success).toBe(false);
    if (!organization.success) {
      expect(organization.error.issues.map((issue) => issue.path[0])).toEqual([
        'organizationName',
        'organizationSlug',
      ]);
    }
    expect(onboardingSchema(false).safeParse(values({ activeStep: 0 })).success).toBe(true);
  });

  test('requires a selected Project when reusing an existing one', () => {
    const result = onboardingSchema(false).safeParse(
      values({ activeStep: 1, projectMode: 'existing', projectId: '' }),
    );
    expect(result.success).toBe(false);
  });

  test('rejects malformed repository names and installation ids', () => {
    expect(
      onboardingSchema(false).safeParse(values({ activeStep: 2, installationId: 'abc' })).success,
    ).toBe(false);
    expect(
      onboardingSchema(false).safeParse(values({ activeStep: 2, fullName: '../repo' })).success,
    ).toBe(false);
    expect(onboardingSchema(false).safeParse(values({ activeStep: 2 })).success).toBe(true);
  });

  test('adds the password step only before the password changes', () => {
    expect(onboardingSteps(true)[0]).toBe('password');
    expect(onboardingSteps(false)[0]).toBe('organization');
    expect(
      onboardingSchema(true).safeParse(values({ activeStep: 0, currentPassword: '' })).success,
    ).toBe(false);
  });
});
