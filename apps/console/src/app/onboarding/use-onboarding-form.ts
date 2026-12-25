'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';

import type { AccountProfile } from '../../lib/account-schema';
import { onboardingSchema, type OnboardingValues } from './onboarding-schema';

type Schema = ReturnType<typeof onboardingSchema>;

export function useOnboardingForm(schema: Schema, account: AccountProfile, step: number) {
  const form = useForm<OnboardingValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      activeStep: step,
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
      organizationMode: account.organizations.length > 0 ? 'existing' : 'create',
      organizationId: '',
      organizationName: '',
      organizationSlug: '',
      projectMode: 'existing',
      projectId: '',
      projectName: '',
      projectSlug: '',
      repositoryMode: 'connect',
      installationId: '',
      fullName: '',
      service: '',
    },
    shouldFocusError: true,
  });
  const values = useWatch({ control: form.control });
  return { form, values };
}
