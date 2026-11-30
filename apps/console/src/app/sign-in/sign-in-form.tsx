'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Link } from '@astryxdesign/core/Link';
import { VStack } from '@astryxdesign/core/Layout';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Controller, useForm, type Control } from 'react-hook-form';
import { useRouter } from 'next/navigation';

import { AuthFrame } from '../../components/auth-frame';
import { FormPasswordInput } from '../../components/form-password-input';
import { ApiClientError } from '../../lib/api-client';
import { errorStatusProps } from '../../lib/form-status';
import { useSignIn } from '../../lib/use-session';
import { signInSchema, type SignInValues } from './form-schema';

export function SignInForm({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const signIn = useSignIn();
  const { control, handleSubmit } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
    shouldFocusError: true,
  });
  const serverError =
    signIn.error instanceof ApiClientError && signIn.error.status === 401
      ? 'Email or password is not valid.'
      : signIn.error != null
        ? 'Graveshift could not sign you in. Try again.'
        : '';

  return (
    <AuthFrame
      title="Sign in"
      description="Use your Account email and password to open your Organizations and Projects."
      footer={<Link href="/register">Create an account</Link>}
    >
      <form
        aria-labelledby="auth-title"
        noValidate
        onSubmit={handleSubmit((values) =>
          signIn.mutate(values, { onSuccess: () => router.push(nextPath) }),
        )}
      >
        <VStack gap={4}>
          {serverError !== '' && (
            <VStack role="alert">
              <Banner status="error" title="Sign-in failed" description={serverError} />
            </VStack>
          )}
          <FormLayout defaultOptionality="required">
            <ControllerEmail control={control} />
            <ControllerPassword control={control} />
          </FormLayout>
          <Button
            label={signIn.isPending ? 'Signing in…' : 'Sign in'}
            variant="primary"
            type="submit"
            width="100%"
            isLoading={signIn.isPending}
          />
        </VStack>
      </form>
    </AuthFrame>
  );
}

function ControllerEmail({ control }: { control: Control<SignInValues> }) {
  return (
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
  );
}

function ControllerPassword({ control }: { control: Control<SignInValues> }) {
  return (
    <Controller
      control={control}
      name="password"
      render={({ field, fieldState }) => (
        <FormPasswordInput
          label="Password"
          name="password"
          autoComplete="current-password"
          value={field.value}
          error={fieldState.error?.message}
          onChange={field.onChange}
          onBlur={field.onBlur}
        />
      )}
    />
  );
}
