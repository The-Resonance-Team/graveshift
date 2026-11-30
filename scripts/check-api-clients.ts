import { posix, relative, resolve } from 'node:path';

const TEST_FILE =
  /(?:\.(?:test|spec|fixture|test-helpers)|[-.]fixtures?)\.[cm]?[jt]sx?$|\/(?:fixtures|test-fixtures)\/|\/testing\.ts$/;
const API_FOLDER = /^(?:apps|packages)\/[^/]+\/src\/api\//;
const ENDPOINT =
  /\b([\w$]+)\.(?:get|post|put|patch|delete|request)\s*\(\s*['"`]\/(?:internal(?:\/|['"`])|api\/events|mcp)/g;
const EXTERNAL = new Set([
  'packages/actuator/src/backends.ts',
  'packages/fixer/src/auth.ts',
  'packages/fixer/src/rest.ts',
  'packages/gateway/src/providers.ts',
  'packages/gateway/src/adapters.ts',
  'packages/metrics/src/client.ts',
  'packages/sources-docker/src/api.ts',
]);
const RAW_FETCH =
  /(?:^\s*|\b(?:await|return|void)\s+|[=(,;]\s*|\?\?\s*)(?:globalThis\.)?fetch\s*(?:\(|[,;)\n])/m;

export function clientViolations(path: string, source: string): string[] {
  if (API_FOLDER.test(path) || TEST_FILE.test(path) || path.includes('/generated/')) return [];
  source = source.replace(/^#![^\n]*(?:\n|$)/, '\n');
  const transpiler = new Bun.Transpiler({ loader: path.endsWith('x') ? 'tsx' : 'ts' });
  const code = transpiler.transformSync(source);
  const imports = transpiler.scanImports(source).map((entry) => entry.path);
  const violations: string[] = [];
  if (
    [...code.matchAll(ENDPOINT)].some((match) => !['app', 'router', 'server'].includes(match[1]!))
  ) {
    violations.push('Graveshift endpoint calls belong in src/api/');
  }
  const compositionRoot =
    path === 'apps/daemon/src/main.ts' || path === 'apps/api/src/app.module.ts';
  for (const specifier of imports) {
    const target = posix.normalize(posix.join(posix.dirname(path), specifier));
    if (
      !compositionRoot &&
      (target === 'apps/daemon/src/api/transport' || target === 'apps/daemon/src/api/work')
    ) {
      violations.push('Raw private transport is restricted to src/api/ and composition roots');
    }
    if (
      !compositionRoot &&
      (specifier === '@nestjs/http-client' || specifier.startsWith('@modelcontextprotocol/client'))
    ) {
      violations.push('HTTP and MCP client SDKs belong in src/api/');
    }
  }
  if (!EXTERNAL.has(path) && RAW_FETCH.test(code)) {
    violations.push('Outbound HTTP belongs in src/api/ or an explicit external adapter');
  }
  return violations;
}

export async function checkApiClients(root: string): Promise<string[]> {
  const files = [...new Bun.Glob('{apps,packages}/*/src/**/*.{ts,tsx}').scanSync({ cwd: root })];
  if (files.length === 0) throw new Error('No application or package source found');
  const findings = await Promise.all(
    files.sort().map(async (file) => {
      const path = relative(root, resolve(root, file));
      const source = await Bun.file(resolve(root, file)).text();
      return clientViolations(path, source).map((message) => `${path}: ${message}`);
    }),
  );
  return findings.flat();
}

if (import.meta.main) {
  const findings = await checkApiClients(resolve(import.meta.dir, '..'));
  if (findings.length > 0) {
    console.error(findings.join('\n'));
    process.exitCode = 1;
  }
}
