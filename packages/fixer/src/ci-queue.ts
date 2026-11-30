import { randomUUID } from 'node:crypto';

import type { Database } from 'bun:sqlite';
import { z } from 'zod';

import { CiJobSchema, ciJobKey } from './ci-job';
import type { CiJob } from './ci-job';

export interface CiClaim {
  readonly job: CiJob;
  readonly owner: string;
}

export function createCiQueue(db: Database, limit = 100) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000) {
    throw new Error('broker queue limit is invalid');
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sandbox_ci_jobs (
      seq INTEGER PRIMARY KEY,
      job_key TEXT NOT NULL UNIQUE,
      payload TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'uncertain', 'done')),
      owner TEXT
    ) STRICT;
  `);
  const enqueueTx = db.transaction((input: CiJob): boolean => {
    const job = CiJobSchema.parse(input);
    if (ciJobKey(job) !== job.jobKey) throw new Error('broker job identity is invalid');
    const existing = db
      .query('SELECT payload FROM sandbox_ci_jobs WHERE job_key = ?')
      .get(job.jobKey);
    if (existing) {
      const previous = CiJobSchema.parse(
        JSON.parse(z.object({ payload: z.string() }).parse(existing).payload),
      );
      if (previous.repository !== job.repository) throw new Error('broker job identity changed');
      return false;
    }
    const count = z
      .object({ total: z.number().int().nonnegative() })
      .parse(
        db.query("SELECT COUNT(*) AS total FROM sandbox_ci_jobs WHERE state != 'done'").get(),
      ).total;
    if (count >= limit) throw new Error('broker queue is full');
    db.query("INSERT INTO sandbox_ci_jobs (job_key, payload, state) VALUES (?, ?, 'queued')").run(
      job.jobKey,
      JSON.stringify(job),
    );
    return true;
  });
  const claimTx = db.transaction((): CiClaim | null => {
    if (
      db
        .query("SELECT 1 FROM sandbox_ci_jobs WHERE state IN ('running', 'uncertain') LIMIT 1")
        .get()
    ) {
      return null;
    }
    const row = db
      .query(
        "SELECT job_key, payload FROM sandbox_ci_jobs WHERE state = 'queued' ORDER BY seq LIMIT 1",
      )
      .get();
    if (!row) return null;
    const parsed = z.object({ job_key: z.string(), payload: z.string() }).parse(row);
    const job = CiJobSchema.parse(JSON.parse(parsed.payload));
    if (job.jobKey !== parsed.job_key || ciJobKey(job) !== job.jobKey)
      throw new Error('broker job is corrupt');
    const owner = randomUUID();
    const result = db
      .query(
        "UPDATE sandbox_ci_jobs SET state = 'running', owner = ? WHERE job_key = ? AND state = 'queued'",
      )
      .run(owner, job.jobKey);
    if (result.changes !== 1) throw new Error('broker claim failed');
    return { job, owner };
  });
  return {
    enqueue: async (job: CiJob): Promise<boolean> => enqueueTx.immediate(job),
    claim: (): CiClaim | null => claimTx.immediate(),
    finish(claim: CiClaim, status: 'published' | 'stale' | 'uncertain'): void {
      if (!['published', 'stale', 'uncertain'].includes(status))
        throw new Error('broker result is invalid');
      const job = CiJobSchema.parse(claim.job);
      if (ciJobKey(job) !== job.jobKey) throw new Error('broker job identity is invalid');
      const result = db
        .query(
          "UPDATE sandbox_ci_jobs SET state = ?, owner = NULL WHERE job_key = ? AND owner = ? AND state = 'running'",
        )
        .run(status === 'uncertain' ? 'uncertain' : 'done', job.jobKey, claim.owner);
      if (result.changes !== 1) throw new Error('broker claim is not owned');
    },
  };
}
