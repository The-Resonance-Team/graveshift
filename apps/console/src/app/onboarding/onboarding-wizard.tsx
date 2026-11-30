'use client';

import { useSession } from '../../lib/use-session';
import { OnboardingWizardContent } from './onboarding-wizard-content';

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
