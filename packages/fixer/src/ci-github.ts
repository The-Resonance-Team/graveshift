import { Octokit } from '@octokit/rest';
import { z } from 'zod';

import { CiJobSchema, CiRepositorySchema, ciJobKey } from './ci-job';
import type { GitHubAppAuth } from './auth';
import type { CiJob, CiRepository } from './ci-job';
import type { CiWorkerOptions } from './ci-worker';

const Sha = z.string().regex(/^[a-f0-9]{40}$/);
const Check = z.object({
  name: z.string(),
  head_sha: Sha,
  external_id: z.string().nullable(),
  status: z.string(),
  conclusion: z.string().nullable(),
  app: z.object({ id: z.number().int().positive() }).nullable(),
});
const Pull = z.object({
  number: z.number().int().positive(),
  state: z.enum(['open', 'closed']),
  head: z.object({ sha: Sha }),
  base: z.object({ repo: z.object({ id: z.number().int().positive(), full_name: z.string() }) }),
});

export function createCiGitHub(options: {
  readonly appId: number;
  readonly repositories: readonly CiRepository[];
  readonly auth: GitHubAppAuth;
  readonly fetch?: typeof fetch;
}): Pick<CiWorkerOptions, 'currentHead' | 'publish'> {
  const appId = z.number().int().positive().parse(options.appId);
  const repositories = z.array(CiRepositorySchema).parse(options.repositories);
  const fetchFn = options.fetch ?? fetch;
  async function context(input: CiJob, signal: AbortSignal) {
    const job = CiJobSchema.parse(input);
    if (
      ciJobKey(job) !== job.jobKey ||
      !repositories.some(
        (repo) =>
          repo.installationId === job.installationId &&
          repo.repositoryId === job.repositoryId &&
          repo.repository === job.repository,
      )
    )
      throw new Error('unauthorized repository');
    const [owner, repo, extra] = job.repository.split('/');
    if (!owner || !repo || extra || ['.', '..'].includes(owner) || ['.', '..'].includes(repo)) {
      throw new Error('invalid repository');
    }
    const token = await options.auth.installationToken(job.repository);
    signal.throwIfAborted();
    return {
      job,
      owner,
      repo,
      client: new Octokit({ auth: token, request: { fetch: fetchFn } }),
      request: { signal, redirect: 'error' as const },
      headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    };
  }
  return {
    currentHead: async (input, signal) => {
      const { job, owner, repo, client, request, headers } = await context(input, signal);
      const response = await client.rest.pulls.get({
        owner,
        repo,
        pull_number: job.pullNumber,
        request,
        headers,
      });
      const pull = Pull.parse(response.data);
      if (
        pull.number !== job.pullNumber ||
        pull.base.repo.id !== job.repositoryId ||
        pull.base.repo.full_name !== job.repository
      )
        throw new Error('pull request identity mismatch');
      return pull.state === 'closed' ? { state: 'closed' } : { state: 'open', sha: pull.head.sha };
    },
    publish: async (input, signal) => {
      const { job, owner, repo, client, request, headers } = await context(input.job, signal);
      if (
        input.name !== 'graveshift/sandbox' ||
        !['success', 'failure'].includes(input.conclusion)
      ) {
        throw new Error('invalid check result');
      }
      const response = await client.rest.checks.listForRef({
        owner,
        repo,
        ref: job.headSha,
        check_name: input.name,
        filter: 'all',
        per_page: 100,
        request,
        headers,
      });
      const listing = z
        .object({
          total_count: z.number().int().nonnegative(),
          check_runs: z.array(Check).max(100),
        })
        .parse(response.data);
      if (listing.total_count !== listing.check_runs.length)
        throw new Error('incomplete check list');
      const existing = listing.check_runs.filter(
        (check) =>
          check.app?.id === appId && check.name === input.name && check.external_id === job.jobKey,
      );
      const valid = (check: z.infer<typeof Check>) =>
        check.head_sha === job.headSha &&
        check.status === 'completed' &&
        check.conclusion === input.conclusion &&
        check.app?.id === appId &&
        check.name === input.name &&
        check.external_id === job.jobKey;
      if (existing.length > 0) {
        if (existing.length !== 1 || !existing[0] || !valid(existing[0]))
          throw new Error('ambiguous check');
        return;
      }
      signal.throwIfAborted();
      const created = await client.rest.checks.create({
        owner,
        repo,
        name: input.name,
        head_sha: job.headSha,
        external_id: job.jobKey,
        status: 'completed',
        conclusion: input.conclusion,
        output: {
          title: 'Sandbox verification',
          summary:
            input.conclusion === 'success'
              ? 'Sandbox verification passed.'
              : 'Sandbox verification failed.',
        },
        request,
        headers,
      });
      if (!valid(Check.parse(created.data))) throw new Error('check acknowledgement mismatch');
    },
  };
}
