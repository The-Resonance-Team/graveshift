// Mirrors identity and GitHub DTOs under apps/api/src/identity/dto and apps/api/src/github/github.dto.ts.
import { z } from 'zod';

export const onboardingStepKeys = [
  'password',
  'organization',
  'project',
  'repository',
  'review',
] as const;

export type OnboardingStepKey = (typeof onboardingStepKeys)[number];

export function onboardingSteps(mustChangePassword: boolean): OnboardingStepKey[] {
  return mustChangePassword
    ? ['password', 'organization', 'project', 'repository', 'review']
    : ['organization', 'project', 'repository', 'review'];
}

const slugMessage = 'Use lowercase letters, numbers, and hyphens.';
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, slugMessage);
const name = z.string().trim().min(1, 'Enter a name.').max(120);
const repositoryName = z
  .string()
  .max(201)
  .regex(new RegExp('^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'), 'Use the owner/repository format.');

export function onboardingSchema(mustChangePassword: boolean) {
  return z
    .object({
      activeStep: z.number().int().min(0).max(4),
      currentPassword: z.string(),
      newPassword: z.string(),
      confirmPassword: z.string(),
      organizationMode: z.enum(['existing', 'create']),
      organizationId: z.string(),
      organizationName: z.string(),
      organizationSlug: z.string(),
      projectMode: z.enum(['existing', 'create']),
      projectId: z.string(),
      projectName: z.string(),
      projectSlug: z.string(),
      repositoryMode: z.enum(['connect', 'later']),
      installationId: z.string(),
      fullName: z.string(),
      service: z.string(),
    })
    .superRefine((values, context) => {
      const steps = onboardingSteps(mustChangePassword);
      const step = steps[values.activeStep];
      const issue = (path: string, message: string) =>
        context.addIssue({ code: 'custom', path: [path], message });
      if (step === 'password') {
        if (values.currentPassword.length === 0)
          issue('currentPassword', 'Enter your current password.');
        if (values.newPassword.length < 12) issue('newPassword', 'Use at least 12 characters.');
        if (values.newPassword !== values.confirmPassword)
          issue('confirmPassword', 'The passwords do not match.');
      }
      if (step === 'organization') {
        if (values.organizationMode === 'existing' && values.organizationId === '') {
          issue('organizationId', 'Select an Organization.');
        }
        if (values.organizationMode === 'create') {
          if (!name.safeParse(values.organizationName).success)
            issue('organizationName', 'Enter a name of 1 to 120 characters.');
          if (!slug.safeParse(values.organizationSlug).success)
            issue('organizationSlug', slugMessage);
        }
      }
      if (step === 'project') {
        if (values.projectMode === 'existing' && values.projectId === '')
          issue('projectId', 'Select a Project.');
        if (values.projectMode === 'create') {
          if (!name.safeParse(values.projectName).success)
            issue('projectName', 'Enter a name of 1 to 120 characters.');
          if (!slug.safeParse(values.projectSlug).success) issue('projectSlug', slugMessage);
        }
      }
      if (step === 'repository' && values.repositoryMode === 'connect') {
        if (!/^[1-9][0-9]{0,14}$/.test(values.installationId))
          issue('installationId', 'Enter the numeric GitHub App installation ID.');
        if (
          !repositoryName.safeParse(values.fullName).success ||
          values.fullName.split('/').some((part) => part === '.' || part === '..')
        ) {
          issue('fullName', 'Use a valid owner/repository name.');
        }
        if (values.service.trim().length === 0 || values.service.length > 100)
          issue('service', 'Enter a service name of 1 to 100 characters.');
      }
      if (step === 'review') {
        if (values.organizationId === '') issue('organizationId', 'Select an Organization.');
        if (values.projectId === '') issue('projectId', 'Select a Project.');
      }
    });
}

export type OnboardingValues = z.infer<ReturnType<typeof onboardingSchema>>;

/** The three fields that name exactly one repository connection. */
export type RepositoryConnectionFields = {
  installationId: string;
  fullName: string;
  service: string;
};
