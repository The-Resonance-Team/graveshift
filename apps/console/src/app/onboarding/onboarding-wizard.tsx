'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import {
  HStack,
  Layout,
  LayoutContent,
  LayoutHeader,
  StackItem,
  VStack,
} from '@astryxdesign/core/Layout';
import { Step, Stepper } from '@astryxdesign/core/Stepper';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import type { AccountProfile } from '../../lib/account-schema';
import { useConsoleProjects } from '../../lib/use-console-projects';
import { useSession } from '../../lib/use-session';
import { PasswordStep } from './access-step-fields';
import {
  onboardingSchema,
  onboardingSteps,
  type OnboardingStepKey,
  type OnboardingValues,
} from './onboarding-schema';
import { RepositoryStep, ReviewStep } from './repository-step-fields';
import { useOnboardingSubmission } from './use-onboarding-submission';
import { OrganizationStep, ProjectStep } from './workspace-step-fields';

const stepLabels: Record<OnboardingStepKey, string> = {
  password: 'Password',
  organization: 'Organization',
  project: 'Project',
  repository: 'GitHub',
  review: 'Review',
};

export function OnboardingWizard({
  githubResult,
  callbackProjectId,
}: {
  githubResult: string | null;
  callbackProjectId: string | null;
}) {
  const session = useSession();
  const account = session.data?.account;
  if (account === undefined) return null;
  return (
    <OnboardingWizardContent
      account={account}
      githubResult={githubResult}
      callbackProjectId={callbackProjectId}
    />
  );
}

function OnboardingWizardContent({
  account,
  githubResult,
  callbackProjectId,
}: {
  account: AccountProfile;
  githubResult: string | null;
  callbackProjectId: string | null;
}) {
  const data = useConsoleProjects();
  const steps = useMemo(
    () => onboardingSteps(account.mustChangePassword),
    [account.mustChangePassword],
  );
  const finalStep = steps.length - 1;
  const [step, setStep] = useState(githubResult === 'connected' ? finalStep : 0);
  const [furthestStep, setFurthestStep] = useState(step);
  const stepRef = useRef<HTMLDivElement>(null);
  const schema = useMemo(
    () => onboardingSchema(account.mustChangePassword),
    [account.mustChangePassword],
  );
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
  const stepKey = steps[step] ?? 'organization';
  const callbackProject = data.projects.find((item) => item.projectId === callbackProjectId);
  const goTo = (next: number) => {
    form.setValue('activeStep', next, { shouldValidate: false });
    setStep(next);
    setFurthestStep((current) => Math.max(current, next));
    requestAnimationFrame(() => stepRef.current?.focus());
  };
  const { submit, activePending, activeError, errorMessage } = useOnboardingSubmission({
    stepKey,
    account,
    form,
    goTo,
  });

  const { setValue } = form;
  useEffect(() => {
    if (githubResult !== 'connected' || callbackProject === undefined) return;
    setValue('organizationId', callbackProject.orgId);
    setValue('organizationMode', 'existing');
    setValue('projectId', callbackProject.projectId);
    setValue('projectMode', 'existing');
    setValue('activeStep', finalStep);
  }, [callbackProject, finalStep, githubResult, setValue]);

  const selectedOrganization = data.organizations.find((item) => item.id === values.organizationId);
  const selectedProject = data.projects.find((item) => item.projectId === values.projectId);
  const organizationLabel =
    selectedOrganization !== undefined
      ? `${selectedOrganization.name} · ${selectedOrganization.slug}`
      : values.organizationName === ''
        ? 'Not selected'
        : `${values.organizationName} · ${values.organizationSlug}`;
  const projectLabel =
    selectedProject !== undefined
      ? `${selectedProject.name} · ${selectedProject.projectId}`
      : values.projectName === ''
        ? 'Not selected'
        : `${values.projectName} · ${values.projectSlug}`;
  const submitLabel =
    stepKey === 'review'
      ? 'Open integrations'
      : stepKey === 'password'
        ? 'Change password and continue'
        : stepKey === 'repository' && values.repositoryMode === 'connect'
          ? 'Connect GitHub'
          : 'Continue';

  return (
    <Layout height="auto" padding={4}>
      <LayoutHeader hasDivider={false}>
        <VStack gap={3}>
          <Heading level={1} id="onboarding-title">
            Set up your workspace
          </Heading>
          <Stepper
            activeStep={step}
            orientation="horizontal"
            onStepClick={(index) => index <= furthestStep && goTo(index)}
            label="Onboarding progress"
            indicatorPosition="on-track"
          >
            {steps.map((key, index) => (
              <Step
                key={key}
                step={index}
                label={stepLabels[key]}
                isDisabled={index > furthestStep}
              />
            ))}
          </Stepper>
        </VStack>
      </LayoutHeader>
      <LayoutContent role="main" padding={4}>
        <VStack gap={4}>
          {githubResult === 'connected' && (
            <Banner
              status="success"
              title="GitHub repository connected"
              description="The Project link was verified and saved."
            />
          )}
          {githubResult === 'error' && (
            <Banner
              status="error"
              title="GitHub connection not completed"
              description="Authorization expired, was denied, or did not match the Project. Try again."
            />
          )}
          {data.error != null && (
            <VStack role="alert">
              <Banner
                status="error"
                title="Workspace data could not load"
                description="Graveshift could not read your Organizations or Projects."
              />
              <Button label="Try again" variant="secondary" onClick={data.reload} />
            </VStack>
          )}
          <form aria-labelledby="onboarding-title" noValidate onSubmit={submit}>
            <VStack gap={4}>
              <VStack ref={stepRef} tabIndex={-1} aria-label={stepLabels[stepKey]}>
                {stepKey === 'password' && <PasswordStep control={form.control} />}
                {stepKey === 'organization' && (
                  <OrganizationStep
                    control={form.control}
                    setValue={form.setValue}
                    organizations={data.organizations}
                  />
                )}
                {stepKey === 'project' && (
                  <ProjectStep
                    control={form.control}
                    setValue={form.setValue}
                    organizationId={values.organizationId ?? ''}
                    projects={data.projects}
                  />
                )}
                {stepKey === 'repository' && (
                  <RepositoryStep control={form.control} setValue={form.setValue} />
                )}
                {stepKey === 'review' && (
                  <ReviewStep
                    organizationLabel={organizationLabel}
                    projectLabel={projectLabel}
                    repositoryLabel={
                      values.repositoryMode === 'later'
                        ? 'Deferred'
                        : values.fullName || 'Not connected'
                    }
                  />
                )}
              </VStack>
              {activeError != null && (
                <VStack role="alert">
                  <Banner
                    status="error"
                    title="Check this step"
                    description={errorMessage(activeError)}
                  />
                </VStack>
              )}
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Button
                  label="Back"
                  variant="secondary"
                  type="button"
                  isDisabled={step === 0}
                  onClick={() => goTo(Math.max(0, step - 1))}
                />
                <StackItem size="fill">
                  <Text color="secondary">
                    Step {step + 1} of {steps.length}
                  </Text>
                </StackItem>
                <Button
                  label={submitLabel}
                  variant="primary"
                  type="submit"
                  isLoading={activePending}
                  isDisabled={data.isLoading && stepKey !== 'password'}
                />
              </HStack>
            </VStack>
          </form>
        </VStack>
      </LayoutContent>
    </Layout>
  );
}
