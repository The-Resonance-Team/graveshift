import { config } from 'dotenv';
import { defineConfig as ormConfig } from '@prisma/orm-postgres/config';
import { definePrismaConfig } from 'prisma/config';

// Load the workspace-root .env when the CLI runs from apps/api.
config({ path: new URL('../../.env', import.meta.url).pathname });

export default definePrismaConfig({
  orm: ormConfig({
    contract: './src/prisma/contract.prisma',
    db: { connection: process.env.DATABASE_URL ?? '' },
    migrations: { dir: 'migrations' },
  }),
});
