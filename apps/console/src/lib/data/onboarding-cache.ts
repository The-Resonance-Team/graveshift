import type { QueryClient } from '@tanstack/react-query';

import type { AccountProfile } from '../account-schema';
import { organizationsKey, sessionKey } from '../query-keys';

export type OnboardingCacheEvent =
  | { type: 'organizationCreated'; accountId: string; account?: AccountProfile }
  | { type: 'projectCreated'; accountId: string };

export function applyOnboardingEvent(cache: QueryClient, event: OnboardingCacheEvent) {
  if (event.type === 'organizationCreated') {
    if (event.account !== undefined) {
      cache.setQueryData<{ account: AccountProfile }>(sessionKey, { account: event.account });
    }
    void cache.invalidateQueries({ queryKey: sessionKey });
    void cache.invalidateQueries({ queryKey: organizationsKey(event.accountId) });
    return;
  }
  void cache.invalidateQueries({ queryKey: organizationsKey(event.accountId) });
}
