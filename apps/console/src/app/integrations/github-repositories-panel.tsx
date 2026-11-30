'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Selector } from '@astryxdesign/core/Selector';
import { Heading, Text } from '@astryxdesign/core/Text';
import { useState } from 'react';

import type { Project } from '../../lib/console-types';
import { useGithubRepositories } from '../../lib/use-github-repositories';
import { RepositorySettingsForm } from './repository-settings-form';

export function GithubRepositoriesPanel({
  projects,
  initialProjectId,
  isLoading,
}: {
  projects: Project[];
  initialProjectId: string | null;
  isLoading: boolean;
}) {
  const [requestedProjectId, setProjectId] = useState(initialProjectId ?? '');
  const projectId = projects.some((project) => project.projectId === requestedProjectId)
    ? requestedProjectId
    : (projects[0]?.projectId ?? '');
  const repositories = useGithubRepositories(projectId);

  if (isLoading) return <Text color="secondary">Loading Projects…</Text>;

  if (projects.length === 0) {
    return (
      <EmptyState
        title="Create a Project first"
        description="Onboarding creates the Organization and Project that own repository links."
        actions={<Link href="/onboarding">Open onboarding</Link>}
      />
    );
  }

  return (
    <VStack gap={4}>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <Selector
          hasClear
          label="Project"
          options={projects.map((project) => ({
            value: project.projectId,
            label: `${project.name} · ${project.projectId}`,
          }))}
          value={projectId === '' ? null : projectId}
          onChange={(value) => setProjectId(value ?? '')}
          width={280}
        />
        <Link href="/onboarding">Connect another repository</Link>
      </HStack>
      {repositories.isPending && <Text color="secondary">Loading repository links…</Text>}
      {repositories.error != null && (
        <VStack role="alert">
          <Banner
            status="error"
            title="Repository links could not load"
            description="Check that you can access this Project, then try again."
          />
          <Button label="Try again" variant="secondary" onClick={() => repositories.refetch()} />
        </VStack>
      )}
      {repositories.data?.length === 0 && (
        <EmptyState
          title="No repository linked"
          description="Connect a GitHub App installation and map a monitored service to one repository."
          actions={<Link href="/onboarding">Connect GitHub</Link>}
        />
      )}
      {repositories.data?.map((link) => {
        const { repository } = link;
        return (
          <Card key={repository.id} padding={4}>
            <VStack gap={3}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Heading level={2}>{link.service}</Heading>
                <Badge
                  label={repository.accessible ? 'GitHub access ready' : 'GitHub access lost'}
                  variant={repository.accessible ? 'success' : 'warning'}
                />
                <Badge label={repository.private ? 'Private' : 'Public'} variant="neutral" />
                <Badge
                  label={repository.autoIssues ? 'Issues on' : 'Issues off'}
                  variant={repository.autoIssues ? 'info' : 'neutral'}
                />
              </HStack>
              <Text>{repository.fullName}</Text>
              <Text color="secondary">
                Installation {repository.installationId}. Each service maps to exactly one linked
                repository.
              </Text>
              {!repository.accessible && (
                <Banner
                  status="warning"
                  title="Reconnect GitHub"
                  description="Repository operations are stopped. History remains available, and you can reconnect this Project."
                />
              )}
              {repository.accessible && (
                <RepositorySettingsForm projectId={projectId} link={link} />
              )}
            </VStack>
          </Card>
        );
      })}
    </VStack>
  );
}
