import type { GithubSyncService } from '../services/github-sync.service';

/** No remote effects in route tests; durable synchronization has its own database suite. */
export const noGithubSync = {
  ensureInTx: async () => {},
  recordPrInTx: async () => {},
  setDesiredState: async () => {},
  settings: async () => {},
  kick: () => {},
  processPending: async () => {},
} as unknown as GithubSyncService;
