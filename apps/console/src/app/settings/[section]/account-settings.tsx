'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Controller, useForm } from 'react-hook-form';

import { FormPasswordInput } from '../../../components/form-password-input';
import { useChangePassword } from '../../../lib/use-account';
import { useSession } from '../../../lib/use-session';
import { passwordFormSchema, type PasswordFormValues } from './password-form-schema';

export function AccountSettings() {
  const session = useSession();
  const changePassword = useChangePassword();
  const { control, handleSubmit, reset } = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordFormSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
    shouldFocusError: true,
  });
  const account = session.data?.account;

  return (
    <VStack gap={4} padding={4}>
      <VStack gap={1}>
        <Text type="label" color="secondary">
          SETTINGS
        </Text>
        <Heading level={1}>Account settings</Heading>
      </VStack>
      {account !== undefined && (
        <VStack gap={3}>
          <Heading level={2}>Account profile</Heading>
          <MetadataList>
            <MetadataListItem label="Email">{account.email}</MetadataListItem>
            <MetadataListItem label="Organizations">
              {account.organizations.length}
            </MetadataListItem>
            <MetadataListItem label="Password change">
              {account.mustChangePassword ? 'Required' : 'Not required'}
            </MetadataListItem>
          </MetadataList>
          {account.mustChangePassword && <Badge label="Change required" variant="warning" />}
        </VStack>
      )}
      <VStack gap={3}>
        <Heading level={2}>Change password</Heading>
        <form
          aria-labelledby="password-title"
          noValidate
          onSubmit={handleSubmit(({ currentPassword, newPassword }) =>
            changePassword.mutate({ currentPassword, newPassword }, { onSuccess: () => reset() }),
          )}
        >
          <VStack gap={3}>
            <Heading level={3} id="password-title">
              Update your Account password
            </Heading>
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
            {changePassword.error != null && (
              <VStack role="alert">
                <Banner
                  status="error"
                  title="Password not changed"
                  description="Check your current password and try again."
                />
              </VStack>
            )}
            {changePassword.isSuccess && (
              <Banner
                status="success"
                title="Password changed"
                description="Your Account password was updated."
              />
            )}
            <Button
              label={changePassword.isPending ? 'Changing password…' : 'Change password'}
              variant="primary"
              type="submit"
              isLoading={changePassword.isPending}
            />
          </VStack>
        </form>
      </VStack>
    </VStack>
  );
}
