import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..', '..');
const workflowsDir = join(root, '.github', 'workflows');
const workflows = readdirSync(workflowsDir)
  .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
  .map((name) => ({
    name,
    content: readFileSync(join(workflowsDir, name), 'utf8'),
  }));

function jobBlocks(content: string): Map<string, string[]> {
  const blocks = new Map<string, string[]>();
  let inJobs = false;
  let current: string | undefined;

  for (const line of content.split('\n')) {
    if (/^jobs:\s*$/.test(line)) {
      inJobs = true;
      continue;
    }
    if (inJobs && /^\S/.test(line)) {
      inJobs = false;
      current = undefined;
    }
    if (!inJobs) continue;

    const match = /^  ([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (match?.[1] !== undefined) {
      current = match[1];
      blocks.set(current, []);
      continue;
    }
    if (current) blocks.get(current)!.push(line);
  }

  return blocks;
}

function hasPullRequestTrigger(content: string): boolean {
  return /^  pull_request:\s*$/m.test(content);
}

function callsReusableWorkflow(lines: string[]): boolean {
  return lines.some((line) => /^\s+uses:\s*\.\//.test(line));
}

describe('CI workflows', () => {
  test('CI and the trusted one-shot jobs install the pinned Bun canary', () => {
    const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const setup = readFileSync(join(root, '.github/actions/setup-bun/action.yml'), 'utf8');
    const oneshot = workflows.find((workflow) => workflow.name === 'oneshot-reusable.yml');
    const dockerfile = readFileSync(join(root, 'deploy/compose/bun.Dockerfile'), 'utf8');
    const example = readFileSync(join(root, 'examples/haunted-candy-shop/Dockerfile'), 'utf8');

    expect(packageJson.packageManager).toMatch(/^bun@\d+\.\d+\.\d+(-canary\.\d+\.\d+)?$/);
    expect(setup).toContain('packageManager');
    expect(setup).toContain('bun --revision');
    expect(setup).toContain('--no-script');
    expect(oneshot?.content.match(/uses: \.\/trusted\/\.github\/actions\/setup-bun/g)).toHaveLength(
      2,
    );
    const image = dockerfile.match(/^FROM (oven\/bun@sha256:[0-9a-f]{64})$/m)?.[1];
    expect(image).toBeDefined();
    expect(example).toContain(`FROM ${image}`);
  });

  test('workflows exist', () => {
    expect(workflows.length).toBeGreaterThan(0);
  });

  test('every workflow declares a concurrency block', () => {
    const missing = workflows
      .filter((workflow) => !/^concurrency:\s*$/m.test(workflow.content))
      .map((workflow) => workflow.name);
    expect(missing).toEqual([]);
  });

  test('every job sets timeout-minutes, except reusable workflow callers', () => {
    const missing: string[] = [];
    for (const workflow of workflows) {
      for (const [name, lines] of jobBlocks(workflow.content)) {
        if (callsReusableWorkflow(lines)) continue;
        if (!lines.some((line) => /^\s+timeout-minutes:\s*\d+\s*$/.test(line))) {
          missing.push(`${workflow.name}:${name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test('every pull request job guards against draft pull requests', () => {
    const unguarded: string[] = [];
    for (const workflow of workflows) {
      if (!hasPullRequestTrigger(workflow.content)) continue;
      for (const [name, lines] of jobBlocks(workflow.content)) {
        if (!lines.some((line) => /^\s+if:.*\bdraft\b/.test(line))) {
          unguarded.push(`${workflow.name}:${name}`);
        }
      }
    }
    expect(unguarded).toEqual([]);
  });

  test('verify depends on every job in ci.yml', () => {
    const ci = workflows.find((workflow) => workflow.name === 'ci.yml');
    expect(ci).toBeDefined();
    const blocks = jobBlocks(ci!.content);
    const verifyLines = blocks.get('verify') ?? [];
    const needsIndex = verifyLines.findIndex((line) => /^\s+needs:/.test(line));
    expect(needsIndex).toBeGreaterThanOrEqual(0);
    // A long dependency list is formatted across several lines. Read the whole
    // needs block, not just its first line.
    const needsBlock = verifyLines.slice(needsIndex).join('\n');
    const listed =
      needsBlock
        .match(/\[([^\]]+)\]/)?.[1]
        ?.split(',')
        .map((name) => name.trim())
        .filter((name) => name.length > 0) ?? [];
    const expected = [...blocks.keys()].filter((name) => name !== 'verify');
    expect(listed.sort()).toEqual(expected.sort());
  });

  test('the database gate runs test:database without a Graveshift daemon', () => {
    const ci = workflows.find((workflow) => workflow.name === 'ci.yml');
    expect(ci).toBeDefined();
    const job = jobBlocks(ci!.content).get('test-database');
    expect(job).toBeDefined();
    const body = job!.join('\n');
    expect(body).toContain('bun run test:database');
    expect(/graveshift[\w-]*daemon|apps\/daemon\/src\/main\.ts/i.test(body)).toBe(false);
  });

  test('CI enforces API client placement and runs Emulate contracts', () => {
    const ci = workflows.find((workflow) => workflow.name === 'ci.yml');
    expect(ci).toBeDefined();
    const jobs = jobBlocks(ci!.content);
    expect(jobs.get('lint')?.join('\n')).toContain('bun run check:api-clients');
    expect(jobs.get('test')?.join('\n')).toContain('bun run test:emulate');
    expect(jobs.get('test')?.join('\n')).toContain('bun run test:unit');
  });

  test('every action ref is a full SHA with a version comment', () => {
    const invalid: string[] = [];
    for (const workflow of workflows) {
      for (const line of workflow.content.split('\n')) {
        if (!/^\s*-?\s*uses:\s/.test(line)) continue;
        if (/^\s*-?\s*uses:\s*\.\//.test(line)) continue;
        if (!/\S+@[0-9a-f]{40}\s+#\s+v\S+/.test(line)) {
          invalid.push(`${workflow.name}: ${line.trim()}`);
        }
      }
    }
    expect(invalid).toEqual([]);
  });

  test('workflows do not reference archived snapshots', () => {
    const references = workflows
      .filter((workflow) => /\bv2-\d+\b/.test(workflow.content))
      .map((workflow) => workflow.name);
    expect(references).toEqual([]);
  });

  test('root tests, config and Bun changes run the CI gates', () => {
    const content = workflows.find((workflow) => workflow.name === 'ci.yml')?.content ?? '';
    for (const input of ['tests/**', 'graveshift.config.yaml', 'bunfig.toml', '.bun-revision']) {
      expect(content).toContain(`- '${input}'`);
    }
  });
});
