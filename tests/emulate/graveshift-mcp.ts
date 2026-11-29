import { startFakeHttp } from '@graveshift/mcp-client/testing';
import { defineEmulator } from 'emulate';

export const MCP_TOKEN = 'graveshift-emulate-mcp-credential';

/** Reuse the SDK test server instead of maintaining a second JSON-RPC implementation. */
export const mcpEmulator = defineEmulator({
  name: 'graveshift-mcp',
  state: () => ({ credential: MCP_TOKEN }),
  setup({ app, state, onDispose }) {
    const http = startFakeHttp({ requireBearer: state.credential });
    onDispose(async () => {
      await (await http).close();
    });
    for (const method of ['GET', 'POST', 'DELETE']) {
      app.on(method, '/mcp', async (request) => {
        const raw = request.req.raw;
        return (await http).fetch(raw.url, {
          method: raw.method,
          headers: raw.headers,
          signal: raw.signal,
          ...(raw.body === null ? {} : { body: await raw.text() }),
        });
      });
    }
  },
});
