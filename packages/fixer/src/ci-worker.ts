import { z } from 'zod';

import { CiJobSchema, CiRepositorySchema, ciJobKey } from './ci-job';
import type { CiJob, CiRepository } from './ci-job';

type Phase = 'sandbox_start' | 'check_publish';
type AuditEvent = { readonly jobKey: string; readonly phase: Phase };

export interface CiWorkerOptions {
  readonly repositories: readonly CiRepository[];
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly currentHead: (job: CiJob, signal: AbortSignal) => Promise<unknown>;
  readonly audit: (event: AuditEvent, signal: AbortSignal) => Promise<unknown>;
  readonly run: (job: CiJob, signal: AbortSignal) => Promise<unknown>;
  // This adapter must publish idempotently for jobKey under the trusted GitHub App.
  readonly publish: (
    input: {
      readonly job: CiJob;
      readonly name: 'graveshift/sandbox';
      readonly conclusion: 'success' | 'failure';
    },
    signal: AbortSignal,
  ) => Promise<void>;
}

const Head = z.discriminatedUnion('state', [
  z.object({ state: z.literal('closed') }),
  z.object({ state: z.literal('open'), sha: z.string().regex(/^[a-f0-9]{40}$/) }),
]);
const Result = z
  .object({
    conclusion: z.enum(['success', 'failure']),
    sandboxDeleted: z.literal(true),
  })
  .strict();

export async function processCiJob(
  input: CiJob,
  options: CiWorkerOptions,
): Promise<{ status: 'published' | 'stale' | 'uncertain' }> {
  const timeoutMs = options.timeoutMs ?? 900_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 86_400_000) {
    return { status: 'uncertain' };
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (options.signal?.aborted) cancel();
  else options.signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, timeoutMs);
  async function bounded<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (controller.signal.aborted) throw new Error('broker attempt cancelled');
    let abort: (() => void) | undefined;
    const cancelled = new Promise<never>((_resolve, reject) => {
      abort = () => reject(new Error('broker attempt cancelled'));
      controller.signal.addEventListener('abort', abort, { once: true });
    });
    try {
      return await Promise.race([run(controller.signal), cancelled]);
    } finally {
      if (abort) controller.signal.removeEventListener('abort', abort);
    }
  }
  try {
    const job = Object.freeze(CiJobSchema.parse(input));
    const repositories = z.array(CiRepositorySchema).parse(options.repositories);
    if (
      ciJobKey(job) !== job.jobKey ||
      !repositories.some(
        (repo) =>
          repo.installationId === job.installationId &&
          repo.repositoryId === job.repositoryId &&
          repo.repository === job.repository,
      )
    )
      return { status: 'uncertain' };
    const current = async () => {
      const head = Head.parse(await bounded((signal) => options.currentHead(job, signal)));
      return head.state === 'open' && head.sha === job.headSha;
    };
    const audit = async (phase: Phase) => {
      const ack = z
        .object({ jobKey: z.literal(job.jobKey), phase: z.literal(phase) })
        .parse(await bounded((signal) => options.audit({ jobKey: job.jobKey, phase }, signal)));
      return ack.jobKey === job.jobKey;
    };
    if (!(await current())) return { status: 'stale' };
    if (!(await audit('sandbox_start'))) return { status: 'uncertain' };
    const result = Result.parse(await bounded((signal) => options.run(job, signal)));
    if (!(await audit('check_publish'))) return { status: 'uncertain' };
    if (!(await current())) return { status: 'stale' };
    await bounded((signal) =>
      options.publish({ job, name: 'graveshift/sandbox', conclusion: result.conclusion }, signal),
    );
    return { status: 'published' };
  } catch {
    return { status: 'uncertain' };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
  }
}
