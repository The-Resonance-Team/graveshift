import { loadGraveshiftConfig } from '@graveshift/config';
import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { authConfig } from '../auth/auth.config';
import { bootConfig, type RootBootConfig } from './boot.config';
import { freezeDeep, GRAVESHIFT_CONFIG } from './config.provider';
import { rootEnvSchema } from './env.schema';

// The merged config is loaded and validated once at boot. No route reads a file.
// The value is deep-frozen at load time: a route can never serve a mutated object.
@Global()
@Module({
  providers: [
    {
      provide: GRAVESHIFT_CONFIG,
      useFactory: async () => freezeDeep(await loadGraveshiftConfig()),
    },
  ],
  exports: [GRAVESHIFT_CONFIG],
})
export class GraveshiftConfigModule {}

// The root schema owns env validation and defaults; factories only compose validated values.
@Global()
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: rootEnvSchema }),
    GraveshiftConfigModule,
  ],
  providers: [
    {
      provide: bootConfig.KEY,
      inject: [ConfigService, GRAVESHIFT_CONFIG],
      useFactory: bootConfig,
    },
    {
      provide: authConfig.KEY,
      inject: [bootConfig.KEY],
      useFactory: (config: RootBootConfig) => config.auth,
    },
  ],
  exports: [bootConfig.KEY, authConfig.KEY],
})
export class RootConfigModule {}
