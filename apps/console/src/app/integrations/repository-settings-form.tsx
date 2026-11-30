'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Controller, useForm } from 'react-hook-form';

import type { GithubRepositoryLink } from '../../lib/console-types';
import { errorStatusProps } from '../../lib/form-status';
import { useGithubIssueSettings } from '../../lib/use-github-repositories';
import {
  repositorySettingsSchema,
  type RepositorySettingsValues,
} from './repository-settings-schema';

export function RepositorySettingsForm({
  projectId,
  link,
}: {
  projectId: string;
  link: GithubRepositoryLink;
}) {
  const { repository } = link;
  const settings = useGithubIssueSettings(projectId);
  const { control, handleSubmit, reset } = useForm<RepositorySettingsValues>({
    resolver: zodResolver(repositorySettingsSchema(repository.private)),
    defaultValues: {
      autoIssues: repository.autoIssues,
      confirmPublic: repository.publicConfirmed,
    },
    shouldFocusError: true,
  });

  return (
    <Card padding={4}>
      <form
        aria-labelledby={`settings-${repository.id}`}
        noValidate
        onSubmit={handleSubmit((values) =>
          settings.mutate(
            {
              projectId,
              service: link.service,
              autoIssues: values.autoIssues,
              confirmPublic: repository.private ? false : values.confirmPublic,
            },
            { onSuccess: () => reset(values) },
          ),
        )}
      >
        <VStack gap={3}>
          <Heading level={3} id={`settings-${repository.id}`}>
            {link.service}
          </Heading>
          <Text color="secondary">
            Create Graveshift issues only for new verified Work items. Existing issues are not
            backfilled.
          </Text>
          <Controller
            control={control}
            name="autoIssues"
            render={({ field }) => (
              <CheckboxInput
                label="Create issues automatically"
                description="Opt in to sanitized issue creation for this service."
                value={field.value}
                onChange={field.onChange}
                htmlName="autoIssues"
              />
            )}
          />
          {!repository.private && (
            <Controller
              control={control}
              name="confirmPublic"
              render={({ field, fieldState }) => (
                <CheckboxInput
                  label="I confirm public issue creation"
                  description="Public repositories make Graveshift issue titles and summaries visible."
                  value={field.value}
                  onChange={field.onChange}
                  htmlName="confirmPublic"
                  {...errorStatusProps(fieldState.error?.message)}
                />
              )}
            />
          )}
          {settings.error != null && (
            <VStack role="alert">
              <Banner
                status="error"
                title="Settings not saved"
                description="Check public confirmation and repository access, then try again."
              />
            </VStack>
          )}
          {settings.isSuccess && (
            <Banner
              status="success"
              title="Issue settings saved"
              description="The Project settings were updated."
            />
          )}
          <Button
            label={settings.isPending ? 'Saving…' : 'Save issue settings'}
            variant="primary"
            type="submit"
            isLoading={settings.isPending}
          />
        </VStack>
      </form>
    </Card>
  );
}
