'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Link } from '@astryxdesign/core/Link';
import { VStack } from '@astryxdesign/core/Layout';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useRouter } from 'next/navigation';
import { Controller, useForm } from 'react-hook-form';

import { ApiClientError } from '../../lib/api-client';
import { errorStatusProps } from '../../lib/form-status';
import { useRegister } from '../../lib/use-session';
import { AuthFrame } from '../../components/auth-frame';
import { FormPasswordInput } from '../../components/form-password-input';
import { registerSchema, type RegisterValues } from './form-schema';

export function RegisterForm() {
  const router = useRouter();
  const register = useRegister();
  const { control, handleSubmit } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: '', password: '', confirmPassword: '' },
    shouldFocusError: true,
  });
  const serverError =
    register.error instanceof ApiClientError && register.error.status === 409
      ? 'An account with this email already exists.'
      : register.error != null
        ? 'Graveshift could not create your account. Try again.'
        : '';

  return (
    <AuthFrame
      title="Create an account"
      description="Register with an email and a password of at least 12 characters."
      footer={<Link href="/sign-in">Back to sign-in</Link>}
    >
      <form
        aria-labelledby="auth-title"
        noValidate
        onSubmit={handleSubmit(({ email, password }) =>
          register.mutate({ email, password }, { onSuccess: () => router.push('/onboarding') }),
        )}
      >
        <VStack gap={4}>
          {serverError !== '' && (
            <VStack role="alert">
              <Banner status="error" title="Registration failed" description={serverError} />
            </VStack>
          )}
          <FormLayout defaultOptionality="required">
            <Controller
              control={control}
              name="email"
              render={({ field, fieldState }) => (
                <TextInput
                  label="Email"
                  htmlName="email"
                  type="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  hasAutoCorrect={false}
                  hasSpellCheck={false}
                  isRequired
                  value={field.value}
                  {...errorStatusProps(fieldState.error?.message)}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                />
              )}
            />
            <Controller
              control={control}
              name="password"
              render={({ field, fieldState }) => (
                <FormPasswordInput
                  label="Password"
                  name="password"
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
                  label="Confirm password"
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
          <Button
            label={register.isPending ? 'Creating account…' : 'Create account'}
            variant="primary"
            type="submit"
            width="100%"
            isLoading={register.isPending}
          />
        </VStack>
      </form>
    </AuthFrame>
  );
}
