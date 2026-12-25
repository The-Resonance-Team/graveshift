import { createHmac, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import { CiRepositorySchema, PositiveId, Repository, ciJobKey } from './ci-job';
import type { CiJob, CiRepository } from './ci-job';
export type { CiJob, CiRepository } from './ci-job';

export interface CiBrokerOptions {
  readonly secret: string;
  readonly repositories: readonly CiRepository[];
  readonly bodyTimeoutMs?: number;
  readonly enqueueTimeoutMs?: number;
  // The durable queue must atomically deduplicate jobKey and return false for a replay.
  readonly enqueue: (job: CiJob) => Promise<boolean>;
}

const MAX_BODY = 1024 * 1024;
class BodyDeadline extends Error {}
const PullRequest = z.object({
  action: z.enum(['opened', 'reopened', 'synchronize']),
  number: PositiveId,
  installation: z.object({ id: PositiveId }),
  repository: z.object({ id: PositiveId, full_name: Repository }),
  pull_request: z.object({
    number: PositiveId,
    base: z.object({ repo: z.object({ id: PositiveId }) }),
    head: z.object({ sha: z.string().regex(/^[a-fA-F0-9]{40}$/) }),
  }),
});

async function readBody(request: Request, timeoutMs: number): Promise<Buffer> {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY)) {
    throw new Error('invalid body size');
  }
  if (!request.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let total = 0;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(new BodyDeadline());
      controller.abort();
    };
    if (request.signal.aborted) onAbort();
    else request.signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(onAbort, timeoutMs);
  });
  try {
    const stream = request.body.pipeTo(
      new WritableStream<Uint8Array>({
        write(chunk) {
          total += chunk.byteLength;
          if (total > MAX_BODY) throw new Error('body is too large');
          chunks.push(Buffer.from(chunk));
        },
      }),
      { signal: controller.signal },
    );
    await Promise.race([stream, deadline]);
    return Buffer.concat(chunks, total);
  } finally {
    controller.abort();
    if (timer !== undefined) clearTimeout(timer);
    if (onAbort) request.signal.removeEventListener('abort', onAbort);
  }
}

export function createCiBroker(options: CiBrokerOptions): (request: Request) => Promise<Response> {
  if (Buffer.byteLength(options.secret) < 32 || typeof options.enqueue !== 'function') {
    throw new Error('broker configuration is invalid');
  }
  const bodyTimeoutMs = options.bodyTimeoutMs ?? 5000;
  const enqueueTimeoutMs = options.enqueueTimeoutMs ?? 5000;
  if (
    !Number.isSafeInteger(bodyTimeoutMs) ||
    bodyTimeoutMs < 1 ||
    bodyTimeoutMs > 30_000 ||
    !Number.isSafeInteger(enqueueTimeoutMs) ||
    enqueueTimeoutMs < 1 ||
    enqueueTimeoutMs > 30_000
  ) {
    throw new Error('broker configuration is invalid');
  }
  const repositories = z.array(CiRepositorySchema).parse(options.repositories);
  return async (request) => {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const signature = /^sha256=([a-f0-9]{64})$/i.exec(
      request.headers.get('x-hub-signature-256') ?? '',
    );
    if (!signature?.[1]) return new Response(null, { status: 401 });
    let body: Buffer;
    try {
      body = await readBody(request, bodyTimeoutMs);
    } catch (error) {
      return new Response(null, { status: error instanceof BodyDeadline ? 408 : 413 });
    }
    const expected = createHmac('sha256', options.secret).update(body).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature[1], 'hex'))) {
      return new Response(null, { status: 401 });
    }
    if (request.headers.get('x-github-event') !== 'pull_request') {
      return new Response(null, { status: 204 });
    }
    const deliveryId = request.headers.get('x-github-delivery') ?? '';
    if (!/^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$/.test(deliveryId)) {
      return new Response(null, { status: 400 });
    }
    let parsed: z.infer<typeof PullRequest>;
    try {
      const payload: unknown = JSON.parse(body.toString('utf8'));
      const { action } = z.object({ action: z.string().min(1).max(64) }).parse(payload);
      if (!['opened', 'reopened', 'synchronize'].includes(action)) {
        return new Response(null, { status: 204 });
      }
      parsed = PullRequest.parse(payload);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (
      parsed.number !== parsed.pull_request.number ||
      parsed.repository.id !== parsed.pull_request.base.repo.id ||
      !repositories.some(
        (repo) =>
          repo.installationId === parsed.installation.id &&
          repo.repositoryId === parsed.repository.id &&
          repo.repository === parsed.repository.full_name,
      )
    )
      return new Response(null, { status: 403 });
    try {
      const headSha = parsed.pull_request.head.sha.toLowerCase();
      const jobKey = ciJobKey({
        installationId: parsed.installation.id,
        repositoryId: parsed.repository.id,
        pullNumber: parsed.number,
        headSha,
      });
      const job: CiJob = {
        deliveryId: deliveryId.toLowerCase(),
        jobKey,
        installationId: parsed.installation.id,
        repositoryId: parsed.repository.id,
        repository: parsed.repository.full_name,
        pullNumber: parsed.number,
        headSha,
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      let acknowledged: boolean;
      try {
        acknowledged = await Promise.race([
          options.enqueue(job),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('queue deadline')), enqueueTimeoutMs);
          }),
        ]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
      if (typeof acknowledged !== 'boolean') throw new Error('queue did not acknowledge');
      return new Response(null, { status: 202 });
    } catch {
      return new Response(null, { status: 503 });
    }
  };
}
