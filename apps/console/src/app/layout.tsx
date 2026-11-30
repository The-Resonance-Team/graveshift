import './globals.css'; // First: declares the cascade-layer order before any Astryx CSS.

import { Theme } from '@astryxdesign/core/theme';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { defaultThemeSlug, themes } from '../astryx-themes';
import { ConsoleShell } from '../components/console-shell';
import { QueryProvider } from '../components/query-provider';
import { getSessionAccount } from '../lib/session';

export const metadata: Metadata = {
  title: 'Graveshift Console',
  description: 'Monitor services, investigate Work items, and publish draft pull requests.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const account = await getSessionAccount();
  return (
    <html lang="en" data-theme="dark">
      <body>
        <Theme theme={themes[defaultThemeSlug]} mode="dark">
          <QueryProvider initialAccount={account}>
            <ConsoleShell>{children}</ConsoleShell>
          </QueryProvider>
        </Theme>
      </body>
    </html>
  );
}
