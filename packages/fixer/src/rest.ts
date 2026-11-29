import { z } from 'zod';

import { createGitHubRequest, GitHubApiError, repositoryArgs } from './github-request';
import type { GitHubAppAuth } from './auth';
import type { GitHubClient } from './client';

export { GitHubApiError } from './github-request';

const sha = z.object({ sha: z.string() });
const treeResponse = z.object({
  truncated: z.boolean(),
  tree: z
    .array(
      z.object({
        path: z.string(),
        sha: z.string(),
        mode: z.string(),
        type: z.enum(['blob', 'tree', 'commit']),
        size: z.number().int().nonnegative().optional(),
      }),
    )
    .max(20_000),
});
const draftResponse = z
  .array(
    z.object({
      number: z.number().int().positive(),
      html_url: z.string(),
      draft: z.boolean(),
      head: z.object({
        ref: z.string(),
        sha: z.string(),
        repo: z.object({ full_name: z.string() }),
      }),
    }),
  )
  .max(2);

export function createRestClient(
  auth: GitHubAppAuth,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 30_000,
): GitHubClient {
  const call = createGitHubRequest(auth, fetchFn, timeoutMs);

  return {
    async getCommitTree(repo, commitSha) {
      return (
        await call(repo, 'GET', z.object({ tree: sha }), (client, parts, request) =>
          client.rest.git.getCommit({
            ...repositoryArgs(parts),
            commit_sha: commitSha,
            request,
          }),
        )
      ).tree.sha;
    },
    async getTree(repo, treeSha) {
      const response = await call(repo, 'GET', treeResponse, (client, parts, request) =>
        client.rest.git.getTree({
          ...repositoryArgs(parts),
          tree_sha: treeSha,
          recursive: '1',
          request,
        }),
      );
      if (response.truncated) throw new GitHubApiError('incomplete GitHub tree');
      return response.tree
        .filter((entry) => entry.type !== 'tree')
        .map((entry) => ({
          path: entry.path,
          blobSha: entry.sha,
          mode: entry.mode,
          ...(entry.size === undefined ? {} : { size: entry.size }),
        }));
    },
    async readBlob(repo, blobSha) {
      const blob = await call(
        repo,
        'GET',
        z.object({
          sha: z.string(),
          encoding: z.literal('base64'),
          content: z.string(),
          size: z
            .number()
            .int()
            .min(0)
            .max(1024 * 1024),
        }),
        (client, parts, request) =>
          client.rest.git.getBlob({
            ...repositoryArgs(parts),
            file_sha: blobSha,
            request,
          }),
      );
      const encoded = blob.content.replace(/\s/g, '');
      const bytes = Buffer.from(encoded, 'base64');
      if (
        blob.sha !== blobSha ||
        bytes.length !== blob.size ||
        bytes.toString('base64') !== encoded
      ) {
        throw new GitHubApiError('invalid GitHub blob');
      }
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (content.includes('\0')) throw new GitHubApiError('binary GitHub blob');
      return content;
    },
    async getExistingDraft(repo, branch, baseSha) {
      const head = branch.replace(/^refs\/heads\//, '');
      const owner = repo.split('/')[0];
      const drafts = await call(repo, 'GET', draftResponse, (client, parts, request) =>
        client.rest.pulls.list({
          ...repositoryArgs(parts),
          state: 'open',
          head: owner + ':' + head,
          per_page: 2,
          request,
        }),
      );
      if (drafts.length === 0) return undefined;
      const existing = drafts[0];
      if (
        drafts.length !== 1 ||
        !existing ||
        !existing.draft ||
        existing.head.ref !== head ||
        existing.head.repo.full_name.toLowerCase() !== repo.toLowerCase()
      ) {
        throw new GitHubApiError('ambiguous existing draft');
      }
      const [commit, ref] = await Promise.all([
        call(
          repo,
          'GET',
          z.object({ sha: z.string(), parents: z.array(sha) }),
          (client, parts, request) =>
            client.rest.git.getCommit({
              ...repositoryArgs(parts),
              commit_sha: existing.head.sha,
              request,
            }),
        ),
        call(repo, 'GET', z.object({ object: sha }), (client, parts, request) =>
          client.rest.git.getRef({
            ...repositoryArgs(parts),
            ref: 'heads/' + head,
            request,
          }),
        ),
      ]);
      if (
        commit.sha !== existing.head.sha ||
        ref.object.sha !== existing.head.sha ||
        commit.parents.length !== 1 ||
        commit.parents[0]?.sha !== baseSha
      ) {
        throw new GitHubApiError('existing draft does not match the recorded base and ref');
      }
      return {
        repo,
        branch: 'refs/heads/' + head,
        number: existing.number,
        url: existing.html_url,
        headSha: existing.head.sha,
      };
    },
    async createBlob(repo, content) {
      return (
        await call(repo, 'POST', sha, (client, parts, request) =>
          client.rest.git.createBlob({
            ...repositoryArgs(parts),
            content,
            encoding: 'utf-8',
            request,
          }),
        )
      ).sha;
    },
    async createTree(repo, baseTree, entries) {
      const tree = entries.map((entry) => ({
        path: entry.path,
        mode: entry.mode ?? '100644',
        type: 'blob' as const,
        sha: entry.sha,
      }));
      return (
        await call(repo, 'POST', sha, (client, parts, request) =>
          client.rest.git.createTree({
            ...repositoryArgs(parts),
            base_tree: baseTree,
            tree,
            request,
          }),
        )
      ).sha;
    },
    async createCommit(repo, message, tree, parent) {
      return (
        await call(repo, 'POST', sha, (client, parts, request) =>
          client.rest.git.createCommit({
            ...repositoryArgs(parts),
            message,
            tree,
            parents: [parent],
            request,
          }),
        )
      ).sha;
    },
    async createRef(repo, ref, commitSha) {
      await call(repo, 'POST', z.unknown(), (client, parts, request) =>
        client.rest.git.createRef({
          ...repositoryArgs(parts),
          ref,
          sha: commitSha,
          request,
        }),
      );
    },
    async createPullRequest(repo, pr) {
      const created = await call(
        repo,
        'POST',
        z.object({ number: z.number(), html_url: z.string() }),
        (client, parts, request) =>
          client.rest.pulls.create({ ...repositoryArgs(parts), ...pr, request }),
      );
      return { number: created.number, url: created.html_url };
    },
    async addLabels(repo, number, labels) {
      await call(repo, 'POST', z.unknown(), (client, parts, request) =>
        client.rest.issues.addLabels({
          ...repositoryArgs(parts),
          issue_number: number,
          labels,
          request,
        }),
      );
    },
  };
}
