import { FormLayout } from '@astryxdesign/core/FormLayout';
import { VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import type { Control } from 'react-hook-form';
import { Controller } from 'react-hook-form';

import { FormPasswordInput } from '../../components/form-password-input';
import type { OnboardingValues } from './onboarding-schema';

export function PasswordStep({ control }: { control: Control<OnboardingValues> }) {
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={2}>Change your password</Heading>
        <Text color="secondary">
          Your Account must change the bootstrap password before it can open Organization routes.
        </Text>
      </VStack>
      <FormLayout defaultOptionality="required">
        <Controller
          control={control}
          name="currentPassword"
          render={({ field, fieldState }) => (
            <FormPasswordInput
              label="Current password"
              name="currentPassword"
              autoComplete="current-password"
              value={field.value}
              error={fieldState.error?.message}
              onChange={field.onChange}
              onBlur={field.onBlur}
            />
          )}
        />
        <Controller
          control={control}
          name="newPassword"
          render={({ field, fieldState }) => (
            <FormPasswordInput
              label="New password"
              name="newPassword"
              autoComplete="new-password"
              description="At least 12 characters."
              value={field.value}
              error={fieldState.error?.message}
              onChange={field.onChange}
              onBlur={field.onBlur}
            />
          )}
        />
        <Controller
          control={control}
          name="confirmPassword"
          render={({ field, fieldState }) => (
            <FormPasswordInput
              label="Confirm new password"
              name="confirmPassword"
              autoComplete="new-password"
              value={field.value}
              error={fieldState.error?.message}
              onChange={field.onChange}
              onBlur={field.onBlur}
            />
          )}
        />
      </FormLayout>
    </VStack>
  );
}
