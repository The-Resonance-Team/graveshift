import { notFound } from 'next/navigation';

import { AccountSettings } from './account-settings';
import { SettingsPreview } from './settings-preview';

export const SETTINGS_SECTIONS = ['account', 'organization', 'project'] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export default async function SettingsPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const active = SETTINGS_SECTIONS.find((value) => value === section);
  if (active === undefined) notFound();
  if (active === 'account') return <AccountSettings />;
  return <SettingsPreview section={active} />;
}
