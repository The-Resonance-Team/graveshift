import { Banner } from '@astryxdesign/core/Banner';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Controller, useWatch, type Control, type UseFormSetValue } from 'react-hook-form';

import { FormTextInput } from '../../components/form-text-input';
import type { OnboardingValues } from './onboarding-schema';

export function RepositoryStep({
  control,
  setValue,
}: {
  control: Control<OnboardingValues>;
  setValue: UseFormSetValue<OnboardingValues>;
}) {
  const repositoryMode = useWatch({ control, name: 'repositoryMode' });
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={2}>Connect a GitHub repository</Heading>
        <Text color="secondary">
          GitHub verifies the installation and your access before Graveshift saves the Project link.
        </Text>
      </VStack>
      <RadioList
        label="Repository timing"
        value={repositoryMode}
        onChange={(value) => setValue('repositoryMode', value === 'later' ? 'later' : 'connect')}
      >
        <RadioListItem label="Connect a repository now" value="connect" />
        <RadioListItem label="Connect a repository later" value="later" />
      </RadioList>
      {repositoryMode === 'connect' ? (
        <FormLayout defaultOptionality="required">
          <Controller
            control={control}
            name="installationId"
            render={({ field, fieldState }) => (
              <FormTextInput
                label="GitHub App installation ID"
                name="installationId"
                value={field.value}
                inputMode="numeric"
                description="Find this in the GitHub App installation settings."
                error={fieldState.error?.message}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
          <Controller
            control={control}
            name="fullName"
            render={({ field, fieldState }) => (
              <FormTextInput
                label="Repository full name"
                name="fullName"
                value={field.value}
                description="For example, owner/repository."
                error={fieldState.error?.message}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
          <Controller
            control={control}
            name="service"
            render={({ field, fieldState }) => (
              <FormTextInput
                label="Monitored service"
                name="service"
                value={field.value}
                description="This service maps to exactly one linked repository."
                error={fieldState.error?.message}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
        </FormLayout>
      ) : (
        <Banner
          status="info"
          title="Repository connection deferred"
          description="You can connect a repository from Onboarding or Integrations later."
        />
      )}
    </VStack>
  );
}

export function ReviewStep({
  organizationLabel,
  projectLabel,
  repositoryLabel,
}: {
  organizationLabel: string;
  projectLabel: string;
  repositoryLabel: string;
}) {
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={2}>Review your workspace</Heading>
        <Text color="secondary">These are the Account-owned resources Graveshift will use.</Text>
      </VStack>
      <MetadataList>
        <MetadataListItem label="Organization">{organizationLabel}</MetadataListItem>
        <MetadataListItem label="Project">{projectLabel}</MetadataListItem>
        <MetadataListItem label="Repository">{repositoryLabel}</MetadataListItem>
      </MetadataList>
      <Banner
        status="info"
        title="Publication policy"
        description="Fixes are draft pull requests only. Graveshift never merges them. Automatic issue creation is opt-in and requires confirmation for public repositories."
      />
    </VStack>
  );
}
