import type { Queryable, TransactionClient } from '../../prisma/types';

/** Atomically append a Project id to a daemon grant's project list. */
export async function appendGrantProject(
  tx: TransactionClient,
  grantName: string,
  projectId: string,
): Promise<void> {
  await tx.execute(
    tx.raw.sql`
      UPDATE "daemon_grants" SET "project_ids" = array_append("project_ids", ${projectId})
      WHERE "name" = ${grantName}
        AND NOT (${projectId} = ANY("project_ids"))
    `
      .affectedCount()
      .build(),
  );
}

/** Allocate the next numeric Project id from the database sequence. */
export async function nextProjectId(db: Queryable): Promise<string> {
  const rows = await db.query(
    db.raw.sql`SELECT nextval('project_numeric_id_seq')::text AS id`
      .returnsRow({ id: 'pg/text@1' })
      .build(),
  );
  const value = rows[0]?.id;
  if (value === undefined) throw new Error('No numeric Project id was assigned');
  return value;
}
