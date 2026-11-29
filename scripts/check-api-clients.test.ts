import { expect, test } from 'bun:test';

import { checkApiClients, clientViolations } from './check-api-clients';

test('rejects inline Graveshift requests in business logic', () => {
  expect(
    clientViolations(
      'apps/daemon/src/fix-context.ts',
      "const result = await api.post('/internal/context', ref, schema);",
    ),
  ).toContain('Graveshift endpoint calls belong in src/api/');
});

test.each([
  [
    'apps/daemon/src/task.ts',
    "import { createPrivateApi } from './api/transport'; createPrivateApi(options);",
  ],
  ['apps/api/src/fix/fix.ts', "import { HttpClient } from '@nestjs/http-client';"],
  [
    'packages/mcp-client/src/task.ts',
    "import { Client } from '@modelcontextprotocol/client'; new Client(info);",
  ],
  ['packages/events/src/publish.ts', 'const send = fetch; await send(url);'],
  ['apps/daemon/src/task.ts', "await fetch(new URL('/internal/context', origin));"],
])('rejects raw transport access outside API modules: %#', (path, source) => {
  expect(clientViolations(path, source).length).toBeGreaterThan(0);
});

test.each([
  ['apps/daemon/src/api/client.ts', "await api.post('/internal/context', ref, schema);"],
  ['apps/daemon/src/task.test.ts', "await api.post('/internal/context', ref, schema);"],
  ['apps/daemon/src/platform.fixture.ts', 'const send = fetch; await send(url);'],
  ['apps/api/src/controller.ts', "router.post('/internal/context', handler);"],
  ['packages/fixer/src/rest.ts', "const send = fetch; await send('https://api.github.com/repos');"],
  [
    'apps/daemon/src/task.ts',
    "// await api.post('/internal/context', ref, schema);\nconst value = 1;",
  ],
])(
  'permits API modules, test seams, inbound handlers and external adapters: %#',
  (path, source) => {
    expect(clientViolations(path, source)).toEqual([]);
  },
);

test('fails closed when the source tree is missing', async () => {
  await expect(checkApiClients('/a-graveshift-tree-that-does-not-exist')).rejects.toThrow();
});
