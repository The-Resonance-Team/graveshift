import { OnboardingWizard } from './onboarding-wizard';

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ github?: string; projectId?: string }>;
}) {
  const { github, projectId } = await searchParams;
  return (
    <OnboardingWizard
      githubResult={github === 'connected' || github === 'error' ? github : null}
      callbackProjectId={projectId ?? null}
    />
  );
}
