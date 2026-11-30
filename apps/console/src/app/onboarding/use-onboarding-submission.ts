import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import type { UseFormReturn } from 'react-hook-form';

import { ApiClientError } from '../../lib/api-client';
import { createOrganization, createProject, onboardOrganization } from '../../lib/api';
import type { AccountProfile } from '../../lib/account-schema';
import { useChangePassword } from '../../lib/use-account';
import { useGithubConnect } from '../../lib/use-github-repositories';
import { applyOnboardingEvent, createdOrganizationId } from '../../lib/data/onboarding-cache';
import type { OnboardingStepKey, OnboardingValues } from './onboarding-schema';

function errorMessage(error: unknown) {
  if (error instanceof ApiClientError && error.status === 409) {
    return 'That name or slug is already used. Choose another value.';
  }
  if (error instanceof ApiClientError && error.status === 403) {
    return 'You do not have access to this Organization or Project.';
  }
  return 'Graveshift could not complete this step. Try again.';
}

export function useOnboardingSubmission(options: {
  stepKey: OnboardingStepKey;
  account: AccountProfile;
  form: UseFormReturn<OnboardingValues>;
  goTo: (step: number) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const changePassword = useChangePassword();
  const connect = useGithubConnect();
  const organization = useMutation({ mutationFn: createOrganization });
  const firstOrganization = useMutation({ mutationFn: onboardOrganization });
  const project = useMutation({
    mutationFn: (input: { orgId: string; name: string; slug: string }) =>
      createProject(input.orgId, { name: input.name, slug: input.slug }),
  });
  const { form, goTo, stepKey, account } = options;

  const submit = form.handleSubmit(async (values) => {
    try {
      if (stepKey === 'password') {
        await changePassword.mutateAsync({
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        });
        form.setValue('currentPassword', '');
        form.setValue('newPassword', '');
        form.setValue('confirmPassword', '');
        goTo(0);
        return;
      }
      if (stepKey === 'organization') {
        if (values.organizationMode === 'create') {
          const body = {
            name: values.organizationName.trim(),
            slug: values.organizationSlug.trim(),
          };
          let orgId: string | undefined;
          if (account.organizations.length === 0) {
            const result = await firstOrganization.mutateAsync(body);
            orgId = createdOrganizationId(result);
            applyOnboardingEvent(queryClient, {
              type: 'organizationCreated',
              accountId: account.id,
              account: result.account,
            });
          } else {
            orgId = (await organization.mutateAsync(body)).id;
            applyOnboardingEvent(queryClient, {
              type: 'organizationCreated',
              accountId: account.id,
            });
          }
          if (orgId === undefined) return;
          form.setValue('organizationId', orgId);
        }
        goTo(form.getValues('activeStep') + 1);
        return;
      }
      if (stepKey === 'project') {
        if (values.projectMode === 'create') {
          const created = await project.mutateAsync({
            orgId: values.organizationId,
            name: values.projectName.trim(),
            slug: values.projectSlug.trim(),
          });
          form.setValue('projectId', created.projectId);
          applyOnboardingEvent(queryClient, { type: 'projectCreated', accountId: account.id });
        }
        goTo(form.getValues('activeStep') + 1);
        return;
      }
      if (stepKey === 'repository') {
        if (values.repositoryMode === 'connect') {
          const result = await connect.mutateAsync({
            projectId: values.projectId,
            installationId: values.installationId.trim(),
            fullName: values.fullName.trim(),
            service: values.service.trim(),
          });
          window.location.assign(result.authorizationUrl);
          return;
        }
        goTo(form.getValues('activeStep') + 1);
        return;
      }
      router.push(`/integrations?projectId=${encodeURIComponent(values.projectId)}`);
    } catch {
      // Mutation state renders the safe error message without exposing API details.
    }
  });

  const activePending =
    stepKey === 'password'
      ? changePassword.isPending
      : stepKey === 'organization'
        ? organization.isPending || firstOrganization.isPending
        : stepKey === 'project'
          ? project.isPending
          : stepKey === 'repository'
            ? connect.isPending
            : false;
  const activeError =
    stepKey === 'password'
      ? changePassword.error
      : stepKey === 'organization'
        ? (organization.error ?? firstOrganization.error)
        : stepKey === 'project'
          ? project.error
          : stepKey === 'repository'
            ? connect.error
            : null;

  return { submit, activePending, activeError, errorMessage };
}
