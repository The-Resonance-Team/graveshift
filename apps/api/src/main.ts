import type { GraveshiftConfig } from '@graveshift/config';

import { createApp } from './app.factory';
import { GRAVESHIFT_CONFIG } from './config/config.provider';
import { IdentityService } from './identity/services/identity.service';
import { PrismaService } from './infra/prisma.service';
import { databaseNow } from './prisma/raw';

async function bootstrap() {
  const app = await createApp();
  try {
    await databaseNow(app.get(PrismaService).client);
    await app.get(IdentityService).bootstrap();
    const config = app.get<GraveshiftConfig>(GRAVESHIFT_CONFIG);
    await app.listen(config.boot.port, config.boot.host);
  } catch (error) {
    await app.close();
    throw error;
  }
}

bootstrap().catch(() => {
  console.error('API startup failed');
  process.exit(1);
});
