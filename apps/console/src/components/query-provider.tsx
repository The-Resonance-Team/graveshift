'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import type { AccountProfile } from '../lib/account-schema';
import { sessionKey } from '../lib/query-keys';

export function QueryProvider({
  children,
  initialAccount,
}: {
  children: ReactNode;
  initialAccount: AccountProfile | null;
}) {
  const [client] = useState(() => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: 30_000 },
        mutations: { retry: false },
      },
    });
    if (initialAccount !== null) {
      queryClient.setQueryData(sessionKey, { account: initialAccount });
    }
    return queryClient;
  });

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
