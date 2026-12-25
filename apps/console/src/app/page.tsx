import { redirect } from 'next/navigation';

import { getSessionAccount } from '../lib/session';

export default async function Home() {
  redirect((await getSessionAccount()) === null ? '/sign-in' : '/onboarding');
}
