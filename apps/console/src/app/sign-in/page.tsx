import { redirect } from 'next/navigation';

import { safeNextPath } from '../../lib/auth-routes';
import { getSessionAccount } from '../../lib/session';
import { SignInForm } from './sign-in-form';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  if ((await getSessionAccount()) !== null) redirect('/onboarding');
  const { next } = await searchParams;
  return <SignInForm nextPath={safeNextPath(next) ?? '/onboarding'} />;
}
