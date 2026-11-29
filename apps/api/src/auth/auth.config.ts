import * as configuration from '@nestjs/config';

import type { RootEnv } from '../config/env.schema';

function createAuthConfig(config: configuration.ConfigService<RootEnv, true>) {
  return {
    jwtSecret: config.getOrThrow('GRAVESHIFT_OAUTH_JWT_SECRET', { infer: true }),
    jwtIssuer: config.getOrThrow('GRAVESHIFT_OAUTH_ISSUER', { infer: true }),
    jwtAudience: config.getOrThrow('GRAVESHIFT_OAUTH_AUDIENCE', { infer: true }),
    defaultTtlSeconds: config.getOrThrow('GRAVESHIFT_CREDENTIAL_TTL_SECONDS', { infer: true }),
    maxTtlSeconds: config.getOrThrow('GRAVESHIFT_CREDENTIAL_MAX_TTL_SECONDS', { infer: true }),
    maxEventBytes: config.getOrThrow('GRAVESHIFT_EVENT_MAX_BYTES', { infer: true }),
    eventRateLimit: config.getOrThrow('GRAVESHIFT_EVENT_RATE_LIMIT', { infer: true }),
    eventRateTtlMs: config.getOrThrow('GRAVESHIFT_EVENT_RATE_TTL_MS', { infer: true }),
  };
}

export const authConfig = Object.assign(createAuthConfig, {
  KEY: configuration.getConfigToken('auth'),
});
