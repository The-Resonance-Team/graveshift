import type { QueryClient } from '@tanstack/react-query';

import type { AccountProfile } from '../account-schema';
import { organizationsKey, sessionKey } from '../query-keys';

export interface OnboardingResponse {
  account: AccountProfile;
}

/** The BFF wraps the Account profile so onboarding has one stable response shape. */
export function onboardingResponse(account: AccountProfile): OnboardingResponse {
  return { account };
}

export function createdOrganizationId(response: OnboardingResponse): string | undefined {
  return response.account.organizations[0]?.orgId;
}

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
