'use client';

import { AppShell } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Center } from '@astryxdesign/core/Center';
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Heading, Text } from '@astryxdesign/core/Text';
import { usePathname } from 'next/navigation';
import { Fragment, useCallback, useMemo, useState, type ReactNode } from 'react';

import type { AccountProfile } from '../lib/account-schema';
import { isPublicPath } from '../lib/auth-routes';
import { useSession, useSignOut } from '../lib/use-session';
import { GlobalAgentSheet } from './global-agent-sheet';

interface NavItem {
  label: string;
  href: string;
}

interface NavGroup {
  title: string;
  items: readonly NavItem[];
}

const groups: readonly NavGroup[] = [
  {
    title: 'General',
    items: [
      { label: 'Overview', href: '/overview' },
      { label: 'Work items', href: '/work-items' },
      { label: 'Credentials', href: '/credentials' },
      { label: 'Deployments', href: '/deployments' },
      { label: 'Agent', href: '/agent' },
      { label: 'Workflows', href: '/workflows' },
    ],
  },
  {
    title: 'Manage',
    items: [
      { label: 'Integrations', href: '/integrations' },
      { label: 'Project settings', href: '/settings/project' },
      { label: 'Organization settings', href: '/settings/organization' },
      { label: 'Account', href: '/settings/account' },
    ],
  },
];

const RESIZABLE = { defaultWidth: 268, minWidth: 220, maxWidth: 360 } as const;

function SessionMessage({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <Center role="main" axis="both" padding={6} minHeight="100%">
      <VStack gap={3} width={420} maxWidth="100%">
        <Heading level={1}>{title}</Heading>
        <Text type="supporting" color="secondary">
          {description}
        </Text>
        {action}
      </VStack>
    </Center>
  );
}

function AuthenticatedConsole({
  children,
  account,
}: {
  children: ReactNode;
  account: AccountProfile;
}) {
  const pathname = usePathname();
  const [isAgentSheetOpen, setIsAgentSheetOpen] = useState(false);
  const signOut = useSignOut();

  const activeLabel =
    groups.flatMap((group) => group.items).find((item) => item.href === pathname)?.label ??
    groups.flatMap((group) => group.items).find((item) => pathname.startsWith(`${item.href}/`))
      ?.label ??
    'Current page';

  const openAgentSheet = useCallback(() => setIsAgentSheetOpen(true), []);
  const sideNavFooter = useMemo(
    () => (
      <SideNavSection title="Account" isHeaderHidden>
        <SideNavItem label="Agent chat (sheet)" onClick={openAgentSheet} />
        <SideNavItem label={account.email} href="/settings/account" />
        <SideNavItem
          label={signOut.isPending ? 'Signing out…' : 'Sign out'}
          onClick={() => signOut.mutate()}
        />
      </SideNavSection>
    ),
    [account.email, openAgentSheet, signOut],
  );
  const navHeader = useMemo(
    () => (
      <SideNavHeading
        heading="Graveshift"
        subheading="Operations console"
        headingHref="/overview"
      />
    ),
    [],
  );
  const sideNav = useMemo(
    () => (
      <SideNav collapsible resizable={RESIZABLE} header={navHeader} footer={sideNavFooter}>
        {groups.map((group, index) => (
          <Fragment key={group.title}>
            {index > 0 ? <Divider /> : null}
            <SideNavSection title={group.title}>
              {group.items.map((item) => (
                <SideNavItem
                  key={item.href}
                  label={item.label}
                  href={item.href}
                  isSelected={pathname === item.href || pathname.startsWith(`${item.href}/`)}
                />
              ))}
            </SideNavSection>
          </Fragment>
        ))}
      </SideNav>
    ),
    [navHeader, sideNavFooter, pathname],
  );

  return (
    <Fragment>
      <AppShell contentPadding={0} variant="surface" sideNav={sideNav}>
        {children}
      </AppShell>
      <GlobalAgentSheet
        isOpen={isAgentSheetOpen}
        onOpenChange={setIsAgentSheetOpen}
        pageLabel={activeLabel}
      />
    </Fragment>
  );
}

export function ConsoleShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const session = useSession();

  if (isPublicPath(pathname)) return <Fragment>{children}</Fragment>;
  if (session.isPending && session.data === undefined) {
    return (
      <Center role="main" axis="both" padding={6} minHeight="100%" aria-busy="true">
        <Text color="secondary">Checking your session…</Text>
      </Center>
    );
  }
  if (session.data === undefined) {
    return (
      <SessionMessage
        title="Sign in required"
        description="Your session is missing or expired. Sign in again to open the console."
        action={<Link href={`/sign-in?next=${encodeURIComponent(pathname)}`}>Go to sign-in</Link>}
      />
    );
  }
  if (session.error != null) {
    return (
      <SessionMessage
        title="Session check failed"
        description="Graveshift could not verify your session with the API."
        action={<Button label="Try again" variant="primary" onClick={() => session.refetch()} />}
      />
    );
  }
  return <AuthenticatedConsole account={session.data.account}>{children}</AuthenticatedConsole>;
}
