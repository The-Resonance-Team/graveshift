import { resolveAgents, type AgentConfig } from '@graveshift/agents';
import type { GraveshiftConfig } from '@graveshift/config';
import * as configuration from '@nestjs/config';

import { authConfig } from '../auth/auth.config';
import { freezeDeep } from './config.provider';
import type { RootEnv } from './env.schema';

// One committed config file at boot is the source of truth for agents and policy.
// Deployment-local secrets and URLs come from the validated environment.
async function loadBootConfig(
  config: configuration.ConfigService<RootEnv, true>,
  graveshift: GraveshiftConfig,
) {
  const natsUrl = config.get('GRAVESHIFT_NATS_URL', { infer: true });
  const mode = config.get('GRAVESHIFT_MODE', { infer: true });
  const adminEmail = config.get('GRAVESHIFT_ROOT_ADMIN_EMAIL', { infer: true });
  const rootAdmin =
    adminEmail === undefined
      ? undefined
      : ({
          email: adminEmail,
          password: config.getOrThrow('GRAVESHIFT_ROOT_ADMIN_PASSWORD', { infer: true }),
          orgName: config.getOrThrow('GRAVESHIFT_ROOT_ORG_NAME', { infer: true }),
          orgSlug: config.getOrThrow('GRAVESHIFT_ROOT_ORG_SLUG', { infer: true }),
        } as const);
  const agents: readonly AgentConfig[] = resolveAgents(graveshift.agents);
  return freezeDeep({
    databaseUrl: config.getOrThrow('DATABASE_URL', { infer: true }),
    ...(natsUrl === undefined ? {} : { natsUrl }),
    natsStream: config.getOrThrow('GRAVESHIFT_NATS_STREAM', { infer: true }),
    ...(rootAdmin === undefined ? {} : { rootAdmin }),
    apiInternalToken: config.getOrThrow('GRAVESHIFT_API_INTERNAL_TOKEN', { infer: true }),
    daemonInternalToken: config.getOrThrow('GRAVESHIFT_DAEMON_INTERNAL_TOKEN', { infer: true }),
    apiUrl: config.getOrThrow('GRAVESHIFT_API_URL', { infer: true }),
    daemonUrl: config.getOrThrow('GRAVESHIFT_DAEMON_URL', { infer: true }),
    agents,
    policy: graveshift.policy,
    gateway: config.getOrThrow('GRAVESHIFT_GATEWAY_CONFIG', { infer: true }),
    ...(mode === undefined ? {} : { mode }),
    auth: authConfig(config),
  } as const);
}

// Unlike registerAs load factories, this projection needs validated env and YAML providers.
export const bootConfig = Object.assign(loadBootConfig, {
  KEY: configuration.getConfigToken('boot'),
});
export type RootBootConfig = configuration.ConfigType<typeof bootConfig>;
