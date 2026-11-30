import { redirect } from 'next/navigation';

import { getSessionAccount } from '../../lib/session';
import { RegisterForm } from './register-form';

export default async function RegisterPage() {
  if ((await getSessionAccount()) !== null) redirect('/onboarding');
  return <RegisterForm />;
}
