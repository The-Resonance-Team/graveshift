import { randomUUID } from 'node:crypto';

import type { Database } from 'bun:sqlite';
import { z } from 'zod';

import { CiJobSchema, ciJobKey } from './ci-job';
import type { CiJob } from './ci-job';

export interface CiClaim {
  readonly job: CiJob;
  readonly owner: string;
}

export function createCiQueue(db: Database, limit = 100, attemptLimit = 1) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000) {
    throw new Error('broker queue limit is invalid');
  }
  if (!Number.isSafeInteger(attemptLimit) || attemptLimit < 1 || attemptLimit > limit) {
    throw new Error('broker attempt limit is invalid');
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sandbox_ci_jobs (
      seq INTEGER PRIMARY KEY,
      job_key TEXT NOT NULL UNIQUE,
      payload TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'uncertain', 'stale', 'blocked', 'done')),
      owner TEXT
    ) STRICT;
  `);
  const enqueueTx = db.transaction((input: CiJob): boolean => {
    const job = CiJobSchema.parse(input);
    if (ciJobKey(job) !== job.jobKey) throw new Error('broker job identity is invalid');
    const existing = db
      .query('SELECT payload, state FROM sandbox_ci_jobs WHERE job_key = ?')
      .get(job.jobKey);
    if (existing) {
      const prior = z.object({ state: z.string(), payload: z.string() }).parse(existing);
      const previous = CiJobSchema.parse(JSON.parse(prior.payload));
      if (previous.repository !== job.repository) throw new Error('broker job identity changed');
      if (prior.state !== 'stale') return false;
      // A new signed delivery for a stale revision must be admissible again.
      db.query("UPDATE sandbox_ci_jobs SET state = 'queued', owner = NULL WHERE job_key = ?").run(
        job.jobKey,
      );
      return true;
    }
    const count = z
      .object({ total: z.number().int().nonnegative() })
      .parse(
        db
          .query(
            "SELECT COUNT(*) AS total FROM sandbox_ci_jobs WHERE state NOT IN ('blocked', 'done')",
          )
          .get(),
      ).total;
    if (count >= limit) throw new Error('broker queue is full');
    db.query("INSERT INTO sandbox_ci_jobs (job_key, payload, state) VALUES (?, ?, 'queued')").run(
      job.jobKey,
      JSON.stringify(job),
    );
    return true;
  });
  const claimTx = db.transaction((): CiClaim | null => {
    const active = z
      .object({ total: z.number().int().nonnegative() })
      .parse(
        db
          .query(
            "SELECT COUNT(*) AS total FROM sandbox_ci_jobs WHERE state IN ('running', 'uncertain')",
          )
          .get(),
      ).total;
    if (active >= attemptLimit) return null;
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
    // Only a trusted reconciler may call this with confirmed sandbox deletion.
    reconcile(claim: CiClaim, status: 'blocked' | 'stale'): void {
      if (status !== 'blocked' && status !== 'stale')
        throw new Error('broker reconciliation is invalid');
      const job = CiJobSchema.parse(claim.job);
      if (ciJobKey(job) !== job.jobKey) throw new Error('broker job identity is invalid');
      const result = db
        .query(
          "UPDATE sandbox_ci_jobs SET state = ?, owner = CASE WHEN ? IN ('stale', 'blocked') THEN owner ELSE NULL END WHERE job_key = ? AND owner = ? AND state IN ('running', 'uncertain', 'blocked')",
        )
        .run(status, status, job.jobKey, claim.owner);
      if (result.changes !== 1) throw new Error('broker claim is not owned');
    },
    finish(claim: CiClaim, status: 'published' | 'stale' | 'uncertain'): void {
      if (!['published', 'stale', 'uncertain'].includes(status))
        throw new Error('broker result is invalid');
      const job = CiJobSchema.parse(claim.job);
      if (ciJobKey(job) !== job.jobKey) throw new Error('broker job identity is invalid');
      const result = db
        .query(
          "UPDATE sandbox_ci_jobs SET state = ?, owner = CASE WHEN ? = 'uncertain' THEN owner ELSE NULL END WHERE job_key = ? AND owner = ? AND state = 'running'",
        )
        .run(status === 'published' ? 'done' : status, status, job.jobKey, claim.owner);
      if (result.changes !== 1) throw new Error('broker claim is not owned');
    },
  };
}
