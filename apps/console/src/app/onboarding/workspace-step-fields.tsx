import { FormLayout } from '@astryxdesign/core/FormLayout';
import { VStack } from '@astryxdesign/core/Layout';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Selector } from '@astryxdesign/core/Selector';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Controller, useWatch, type Control, type UseFormSetValue } from 'react-hook-form';

import { errorStatusProps } from '../../lib/form-status';
import { FormTextInput } from '../../components/form-text-input';
import type { Organization, Project } from '../../lib/console-types';
import type { OnboardingValues } from './onboarding-schema';

export function OrganizationStep({
  control,
  setValue,
  organizations,
}: {
  control: Control<OnboardingValues>;
  setValue: UseFormSetValue<OnboardingValues>;
  organizations: Organization[];
}) {
  const organizationMode = useWatch({ control, name: 'organizationMode' });
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={2}>Choose an Organization</Heading>
        <Text color="secondary">An Organization owns Projects and Memberships.</Text>
      </VStack>
      <RadioList
        label="Organization choice"
        value={organizationMode}
        onChange={(value) =>
          setValue('organizationMode', value === 'create' ? 'create' : 'existing')
        }
      >
        <RadioListItem label="Use an existing Organization" value="existing" />
        <RadioListItem label="Create an Organization" value="create" />
      </RadioList>
      {organizationMode === 'existing' ? (
        <Controller
          control={control}
          name="organizationId"
          render={({ field, fieldState }) => (
            <Selector
              hasClear
              label="Organization"
              options={organizations.map((organization) => ({
                value: organization.id,
                label: `${organization.name} · ${organization.slug}`,
              }))}
              value={field.value === '' ? null : field.value}
              onChange={(value) => field.onChange(value ?? '')}
              placeholder="Choose an Organization"
              isRequired
              {...errorStatusProps(fieldState.error?.message)}
            />
          )}
        />
      ) : (
        <FormLayout defaultOptionality="required">
          <Controller
            control={control}
            name="organizationName"
            render={({ field, fieldState }) => (
              <FormTextInput
                label="Organization name"
                name="organizationName"
                value={field.value}
                error={fieldState.error?.message}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
          <Controller
            control={control}
            name="organizationSlug"
            render={({ field, fieldState }) => (
              <FormTextInput
                label="Organization slug"
                name="organizationSlug"
                value={field.value}
                description="Lowercase letters, numbers, and hyphens."
                error={fieldState.error?.message}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
        </FormLayout>
      )}
    </VStack>
  );
}

export function ProjectStep({
  control,
  setValue,
  organizationId,
  projects,
}: {
  control: Control<OnboardingValues>;
  setValue: UseFormSetValue<OnboardingValues>;
  organizationId: string;
  projects: Project[];
}) {
  const projectMode = useWatch({ control, name: 'projectMode' });
  const options = projects.filter((project) => project.orgId === organizationId);
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={2}>Choose a Project</Heading>
        <Text color="secondary">Repository links and Work items belong to one Project.</Text>
      </VStack>
      <RadioList
        label="Project choice"
        value={projectMode}
        onChange={(value) => setValue('projectMode', value === 'create' ? 'create' : 'existing')}
      >
        <RadioListItem label="Use an existing Project" value="existing" />
        <RadioListItem label="Create a Project" value="create" />
      </RadioList>
      {projectMode === 'existing' ? (
        <Controller
          control={control}
          name="projectId"
          render={({ field, fieldState }) => (
            <Selector
              hasClear
              label="Project"
              options={options.map((project) => ({
                value: project.projectId,
                label: `${project.name} · ${project.projectId}`,
              }))}
              value={field.value === '' ? null : field.value}
              onChange={(value) => field.onChange(value ?? '')}
              placeholder="Choose a Project"
              isRequired
              {...errorStatusProps(fieldState.error?.message)}
            />
          )}
        />
      ) : (
        <FormLayout defaultOptionality="required">
          <Controller
            control={control}
            name="projectName"
            render={({ field, fieldState }) => (
              <FormTextInput
                label="Project name"
                name="projectName"
                value={field.value}
                error={fieldState.error?.message}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
          <Controller
            control={control}
            name="projectSlug"
            render={({ field, fieldState }) => (
              <FormTextInput
                label="Project slug"
                name="projectSlug"
                value={field.value}
                description="Lowercase letters, numbers, and hyphens."
                error={fieldState.error?.message}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
        </FormLayout>
      )}
    </VStack>
  );
}
