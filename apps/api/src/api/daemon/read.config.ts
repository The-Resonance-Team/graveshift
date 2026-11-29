import { Global, Module } from '@nestjs/common';
import * as configuration from '@nestjs/config';
import { HttpClientModule } from '@nestjs/http-client';

import type { RootEnv } from '../../config/env.schema';
import { DaemonReadClient } from './read.client';

/**
 * ADR 0020: the named read client presents the same daemon internal token the
 * command hop uses. There is no separate read token and no default value.
 */
function projectDaemonReadConfig(config: configuration.ConfigService<RootEnv, true>) {
  return {
    baseUrl: config.getOrThrow('GRAVESHIFT_DAEMON_READ_URL', { infer: true }),
    token: config.getOrThrow('GRAVESHIFT_DAEMON_INTERNAL_TOKEN', { infer: true }),
  };
}

export const daemonReadConfig = Object.assign(projectDaemonReadConfig, {
  KEY: configuration.getConfigToken('daemonRead'),
});
type DaemonReadConfig = configuration.ConfigType<typeof daemonReadConfig>;

@Global()
@Module({
  providers: [
    {
      provide: daemonReadConfig.KEY,
      inject: [configuration.ConfigService],
      useFactory: daemonReadConfig,
    },
  ],
  exports: [daemonReadConfig.KEY],
})
export class DaemonReadConfigModule {}

/** One named, typed client for the daemon read surface. No other module calls the daemon. */
@Module({
  imports: [
    HttpClientModule.registerAsync({
      name: 'daemon-read',
      inject: [daemonReadConfig.KEY],
      useFactory: (config: DaemonReadConfig) => ({
        baseUrl: config.baseUrl,
        headers: { authorization: `Bearer ${config.token}` },
        timeout: '2s',
        retry: false,
      }),
    }),
  ],
  providers: [DaemonReadClient],
  exports: [HttpClientModule, DaemonReadClient],
})
export class DaemonReadClientModule {}
