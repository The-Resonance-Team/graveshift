import { resolve } from 'node:path';

// Remove after this migration merges. Counts pin every consumer before a bulk edit.
const consumers = [
  ['apps/api/src/actions/action.repo.ts', 1, 0],
  ['apps/api/src/app.module.ts', 0, 2],
  ['apps/api/src/auth/controllers/sentry-events.controller.ts', 0, 2],
  ['apps/api/src/auth/oauth-client-access.strategy.ts', 0, 2],
  ['apps/api/src/auth/oauth-client-credentials.strategy.ts', 0, 2],
  ['apps/api/src/auth/payload-size.interceptor.ts', 0, 2],
  ['apps/api/src/auth/services/credential.service.ts', 0, 2],
  ['apps/api/src/auth/services/oauth-token.service.ts', 0, 2],
  ['apps/api/src/auth/throttle-key.generator.ts', 0, 2],
  ['apps/api/src/deploys/guards/deploy-auth.guard.ts', 0, 2],
  ['apps/api/src/deploys/testing/deploy-http.fixture.ts', 2, 2],
  ['apps/api/src/identity/guards/account-auth.guard.ts', 0, 2],
  ['apps/api/src/identity/services/identity.service.ts', 2, 2],
  ['apps/api/src/internal/internal-config.controller.ts', 2, 0],
  ['apps/api/src/internal/internal-http.module.ts', 2, 0],
  ['apps/api/src/internal/policy-context.service.ts', 2, 0],
  ['apps/api/src/mcp/events/events.config.ts', 2, 0],
  ['apps/api/src/mcp/mcp.module.ts', 2, 0],
  ['apps/api/src/work-items/testing/work-http.fixture.ts', 0, 2],
  ['apps/api/src/work-items/work-ingress.service.ts', 2, 0],
  ['apps/api/src/work-items/work-items.module.ts', 2, 0],
  ['apps/api/test/config-test-helpers.ts', 0, 3],
  ['apps/api/test/database/deploys-http.db.test.ts', 2, 2],
  ['apps/api/test/fakes/auth-test-helpers.ts', 2, 2],
  ['apps/api/test/fakes/identity-app.fixture.ts', 2, 2],
  ['apps/api/test/mcp-events.e2e.test.ts', 0, 2],
  ['apps/api/test/mcp-http.e2e.test.ts', 0, 2],
  ['apps/api/test/work-fix-scopes.e2e.test.ts', 0, 2],
  ['apps/api/test/work-items-audit.e2e.test.ts', 0, 2],
  ['apps/api/test/work-items-read-scope.e2e.test.ts', 0, 2],
  ['apps/api/test/work-items.e2e.test.ts', 0, 2],
  ['apps/daemon/src/platform-http.fixture.ts', 2, 0],
  ['apps/daemon/src/transport.test.ts', 2, 0],
] as const;

const root = resolve(import.meta.dir, '..');
const write = Bun.argv.includes('--write');
const check = Bun.argv.includes('--check');
if (write && check) throw new Error('Choose --write or --check');

const changes: { path: string; text: string }[] = [];
function normalizeTypeImports(text: string): string {
  const normalized = text.replace(
    /import\s*\{([^}]+)\}\s*from\s*(['"])([^'"]+)\2;/g,
    (statement, names: string, quote: string, source: string) => {
      const parts = names
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);
      if (!parts.every((name) => name.startsWith('type '))) return statement;
      return (
        'import type { ' +
        parts.map((name) => name.slice(5)).join(', ') +
        ' } from ' +
        quote +
        source +
        quote +
        ';'
      );
    },
  );
  const authImport = normalized.match(/^import \{ authConfig \} from '[^']+';\n/);
  if (!authImport) return normalized;
  const body = normalized.slice(authImport[0].length);
  const localImport = body.search(/^import (?:type )?(?:\* as \w+|\{[^}]*\}) from ['"]\./m);
  return localImport < 0
    ? normalized
    : body.slice(0, localImport) + authImport[0] + body.slice(localImport);
}
const sources = await Promise.all(consumers.map(([path]) => Bun.file(resolve(root, path)).text()));
for (const [index, [path, expectedBoot, expectedAuth]] of consumers.entries()) {
  const text = sources[index];
  if (text === undefined) throw new Error('Missing migration source: ' + path);
  const oldBoot = [...text.matchAll(/\bBOOT_CONFIG\b/g)].length;
  const oldAuth = [...text.matchAll(/\bCREDENTIAL_CONFIG\b/g)].length;
  if (oldBoot === 0 && oldAuth === 0) {
    const newBoot = [...text.matchAll(/\bbootConfig\b/g)].length;
    const newAuth = [...text.matchAll(/\bauthConfig\b/g)].length;
    if (newBoot !== expectedBoot || newAuth !== expectedAuth) {
      throw new Error('Migrated reference count changed: ' + path);
    }
    const normalized = normalizeTypeImports(text);
    if (normalized !== text) changes.push({ path, text: normalized });
    continue;
  }
  if (oldBoot !== expectedBoot || oldAuth !== expectedAuth) {
    throw new Error('Original reference count changed: ' + path);
  }
  let authPath: string | undefined;
  let updated = text.replace(
    /import\s*\{([^}]+)\}\s*from\s*(['"])([^'"]+)\2;/g,
    (statement, names: string, quote: string, source: string) => {
      const parts = names
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);
      if (!parts.includes('BOOT_CONFIG') && !parts.includes('CREDENTIAL_CONFIG')) return statement;
      if (parts.includes('CREDENTIAL_CONFIG')) {
        if (!source.endsWith('/auth.types')) throw new Error('Unexpected auth import: ' + path);
        authPath = source.replace(/auth\.types$/, 'auth.config');
      }
      const retained = parts
        .filter((name) => name !== 'CREDENTIAL_CONFIG')
        .map((name) => (name === 'BOOT_CONFIG' ? 'bootConfig' : name));
      return retained.length === 0
        ? ''
        : 'import { ' + retained.join(', ') + ' } from ' + quote + source + quote + ';';
    },
  );
  updated = updated.replace(/\bBOOT_CONFIG\b/g, 'bootConfig.KEY');
  updated = updated.replace(/\bCREDENTIAL_CONFIG\b/g, 'authConfig.KEY');
  if (oldAuth > 0) {
    if (!authPath) throw new Error('Missing auth namespace import: ' + path);
    updated = "import { authConfig } from '" + authPath + "';\n" + updated;
  }
  changes.push({ path, text: normalizeTypeImports(updated) });
}
if (check && changes.length > 0) throw new Error('Unmigrated configuration consumers remain');
if (write) {
  await Promise.all(changes.map((change) => Bun.write(resolve(root, change.path), change.text)));
}
console.warn(
  (write ? 'Migrated ' : check ? 'Verified ' : 'Would migrate ') +
    (check ? consumers.length : changes.length) +
    ' configuration consumers',
);
