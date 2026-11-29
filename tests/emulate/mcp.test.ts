import { createGraveshiftMcp, GraveshiftMcpAuthError } from '@graveshift/mcp-client';
import { FAKE_INCIDENT_ID, FAKE_POSTMORTEM, FAKE_SERVICES } from '@graveshift/mcp-client/testing';
import { expect, test } from 'bun:test';
import { createEmulator } from 'emulate';

import { mcpEmulator, MCP_TOKEN } from './graveshift-mcp';

test('the MCP client completes handshake, tool and resource calls over Emulate HTTP', async () => {
  const server = await createEmulator({ service: mcpEmulator, port: 0 });
  const client = createGraveshiftMcp({
    transport: 'streamable-http',
    url: `${server.url}/mcp`,
    credential: MCP_TOKEN,
    maxRetries: 0,
  });
  try {
    expect(await client.listServices()).toEqual([...FAKE_SERVICES]);
    expect(await client.readPostmortem(FAKE_INCIDENT_ID)).toBe(FAKE_POSTMORTEM);
  } finally {
    await client.close();
    await server.close();
  }
});

test('the MCP client reports a rejected HTTP credential without retrying it', async () => {
  const server = await createEmulator({ service: mcpEmulator, port: 0 });
  const client = createGraveshiftMcp({
    transport: 'streamable-http',
    url: `${server.url}/mcp`,
    credential: 'incorrect-token',
    maxRetries: 0,
  });
  try {
    await expect(client.listServices()).rejects.toThrow(GraveshiftMcpAuthError);
  } finally {
    await client.close();
    await server.close();
  }
});
