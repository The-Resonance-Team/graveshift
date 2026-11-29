import { FixResultSchema, TriageResultSchema } from '@graveshift/work';
import { defineEmulator } from 'emulate';

import { createCommandHandler } from '../../apps/daemon/src/command-handler';
import { item } from '../../apps/daemon/src/flow-fixtures';
import { createReadHandler } from '../../apps/daemon/src/read-handler';
import { apiSeed, PROJECT } from './graveshift-api';

export const DAEMON_TOKEN = 'graveshift-emulate-daemon-token-00000000';

export function daemonSeed() {
  const api = apiSeed();
  const view = api.hauntings[0];
  if (!view) throw new Error('Missing Haunting seed');
  return {
    token: DAEMON_TOKEN,
    view,
    facts: api.facts,
    triage: TriageResultSchema.parse({ item: item(), autoFix: null }),
    fix: FixResultSchema.parse({
      item: item(),
      trigger: 'fix_now',
      effect: 'deny',
      ok: false,
      pr: null,
      reason: 'low_confidence',
      failure: 'policy_denied',
      routing: null,
      attemptId: 'attempt-1',
    }),
  };
}

/** Emulate owns lifecycle and seed reset; production handlers own the wire contract. */
export const daemonEmulator = defineEmulator({
  name: 'graveshift-daemon',
  state: daemonSeed,
  setup({ app, state }) {
    const edge = { token: state.token, projectIds: [PROJECT], timeoutMs: 1000, maxBytes: 65_536 };
    const read = createReadHandler({
      ...edge,
      reads: {
        services: async () => [
          { name: state.view.incident.service, status: state.view.incident.state },
        ],
        incidents: async () => [state.view],
        incident: async (_projectId, id) => (state.view.incident.id === id ? state.view : null),
        logs: async () => ['first line', 'second line'],
        metric: async () => 0.2,
        context: async () => state.facts,
        counters: async () => ({ source: 'wired', counters: state.facts.counters }),
      },
    });
    const command = createCommandHandler({
      ...edge,
      commands: {
        triage: async () => state.triage,
        fixNow: async () => state.fix,
        answer: async () => state.fix,
      },
    });
    app.post('/internal/read/:action', (request) => read(request.req.raw));
    app.post('/internal/work/:action', (request) => command(request.req.raw));
  },
});
