import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { createDb } from '../prisma/db';

/** Client construction is lazy; main checks the connection before listening. */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: ReturnType<typeof createDb>;
  readonly orm: ReturnType<typeof createDb>['orm'];
  readonly transaction: ReturnType<typeof createDb>['transaction'];

  constructor(config?: ConfigService) {
    const instance = createDb((config?.get<string>('DATABASE_URL') ?? process.env.DATABASE_URL)!);
    this.client = instance;
    this.orm = instance.orm;
    this.transaction = instance.transaction;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.close();
  }
}
