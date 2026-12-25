import type { PostgresClient, PostgresTransactionContext } from '@prisma/orm-postgres/runtime';

import type { Contract } from './contract.d.js';

/** Native client or transaction context that can run raw SQL. */
type DbOrTransaction = PostgresClient<Contract> | PostgresTransactionContext<Contract>;

/** Transaction-scoped advisory lock. */
export async function advisoryLock(db: DbOrTransaction, key: string): Promise<void> {
  await db.execute(
    db.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`
      .affectedCount()
      .build(),
  );
}

/** Clock from the database (timestamptz decoded as Date). */
export async function databaseNow(db: DbOrTransaction): Promise<Date> {
  const rows = await db.query(
    db.raw.sql`SELECT clock_timestamp() AS at`.returnsRow({ at: 'pg/timestamptz-date@1' }).build(),
  );
  const at = rows[0]?.at;
  if (at === undefined) throw new Error('The database clock is unavailable');
  return at;
}
