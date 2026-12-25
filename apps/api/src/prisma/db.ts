import 'dotenv/config';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

import type { Contract } from './contract.d.js';
import contractJson from './contract.json';

export const contract = contractFromJson<Contract>(contractJson);

/** Create an isolated Prisma 8 client sharing the emitted contract. */
export function createDb(url: string = process.env.DATABASE_URL!) {
  return postgres({ contract, url });
}

/** Process-wide client used for contract metadata (native enums) and control-plane access. */
export const db = createDb();
