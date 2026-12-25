import type { OnboardingStepKey } from './onboarding-schema';

export const stepLabels: Record<OnboardingStepKey, string> = {
  password: 'Password',
  organization: 'Organization',
  project: 'Project',
  repository: 'GitHub',
  review: 'Review',
};

export const submitLabels: Record<OnboardingStepKey, string> = {
  password: 'Change password and continue',
  organization: 'Continue',
  project: 'Continue',
  repository: 'Continue',
  review: 'Open integrations',
};

export const connectLabel = 'Connect GitHub';
