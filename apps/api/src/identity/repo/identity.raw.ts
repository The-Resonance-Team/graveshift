import type { PostgresClient, PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import type { Contract } from '../../prisma/contract.d.js';

/** Atomically append a Project id to a daemon grant's project list. */
export async function appendGrantProject(
  tx: PostgresTransactionContext<Contract>,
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
export async function nextProjectId(
  db: PostgresClient<Contract> | PostgresTransactionContext<Contract>,
): Promise<string> {
  const rows = await db.query(
    db.raw.sql`SELECT nextval('project_numeric_id_seq')::text AS id`
      .returnsRow({ id: 'pg/text@1' })
      .build(),
  );
  const value = rows[0]?.id;
  if (value === undefined) throw new Error('No numeric Project id was assigned');
  return value;
}
