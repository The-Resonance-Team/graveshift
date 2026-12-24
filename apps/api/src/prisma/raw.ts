import type { Queryable } from './types';

/** Transaction-scoped advisory lock (Prisma 8 replacement for $queryRaw advisory locks). */
export async function advisoryLock(db: Queryable, key: string): Promise<void> {
  await db.execute(
    db.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`
      .affectedCount()
      .build(),
  );
}

/** Clock from the database (timestamptz decoded as Date). */
export async function databaseNow(db: Queryable): Promise<Date> {
  const rows = await db.query(
    db.raw.sql`SELECT clock_timestamp() AS at`.returnsRow({ at: 'pg/timestamptz-date@1' }).build(),
  );
  const at = rows[0]?.at;
  if (at === undefined) throw new Error('The database clock is unavailable');
  return at;
}
