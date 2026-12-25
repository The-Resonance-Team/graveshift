import { expect, test } from 'bun:test';

import { createAgentModelProxy } from './agent-model-proxy';

test('a failed audit withholds the buffered model response', async () => {
  const events: string[] = [];
  const proxy = createAgentModelProxy({
    agent: 'fixture-agent',
    model: 'fixture-model',
    system: 'trusted instruction',
    allowedTools: [],
    maxOutputTokens: 512,
    reserve: async () => {
      events.push('reserve');
      return { id: 'lease-1' };
    },
    complete: async () => {
      events.push('complete');
      return {
        model: 'fixture-model',
        content: 'model output',
        toolCalls: [],
        finishReason: 'stop',
        usage: { input: 10, output: 4 },
      };
    },
    settle: async () => {
      events.push('settle');
      return true;
    },
    audit: async () => {
      events.push('audit');
      throw new Error('audit unavailable');
    },
  });
  const result = await proxy({
    model: 'fixture-model',
    stream: true,
    max_tokens: 128,
    messages: [{ role: 'user', content: 'hello' }],
    tools: [],
  });
  expect(result).toEqual({ status: 'unavailable' });
  expect(events).toEqual(['reserve', 'complete', 'settle', 'audit']);
});

test('redacts secrets throughout the agent request before calling the model', async () => {
  const secret = 'DB_PASSWORD=fixturePassword123';
  let forwarded = '';
  const proxy = createAgentModelProxy({
    agent: 'fixture-agent',
    model: 'fixture-model',
    system: 'trusted instruction',
    allowedTools: ['read_file'],
    maxOutputTokens: 512,
    reserve: async () => ({ id: 'lease-1' }),
    complete: async (request) => {
      forwarded = JSON.stringify(request);
      return {
        model: 'fixture-model',
        content: 'done',
        toolCalls: [],
        finishReason: 'stop',
        usage: { input: 10, output: 4 },
      };
    },
    settle: async () => true,
    audit: async (event) => ({ id: event.id, status: event.status }),
  });
  await proxy({
    model: 'fixture-model',
    stream: true,
    max_tokens: 128,
    messages: [
      { role: 'user', content: secret },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: { name: 'read_file', arguments: JSON.stringify({ query: secret }) },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call-1', content: 'result' },
    ],
    tools: [
      {
        type: 'function',
        function: {
          name: 'read_file',
          description: secret,
          parameters: { type: 'object', description: secret },
        },
      },
    ],
  });
  expect(forwarded).not.toBe('');
  expect(forwarded).not.toContain('fixturePassword123');
  expect(forwarded).toContain('[REDACTED:');
});

test('structured tool arguments do not expose secret-valued fields', async () => {
  let forwarded = '';
  const proxy = createAgentModelProxy({
    agent: 'fixture-agent',
    model: 'fixture-model',
    system: 'trusted instruction',
    allowedTools: ['read_file'],
    maxOutputTokens: 512,
    reserve: async () => ({ id: 'lease-1' }),
    complete: async (request) => {
      forwarded = JSON.stringify(request);
      return {
        model: 'fixture-model',
        content: 'done',
        toolCalls: [],
        finishReason: 'stop',
        usage: { input: 10, output: 4 },
      };
    },
    settle: async () => true,
    audit: async (event) => ({ id: event.id, status: event.status }),
  });
  await proxy({
    model: 'fixture-model',
    stream: true,
    max_tokens: 128,
    messages: [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: { name: 'read_file', arguments: JSON.stringify({ api_key: 't0ps3cret' }) },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call-1', content: 'result' },
    ],
    tools: [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object' } } }],
  });
  expect(forwarded).not.toBe('');
  expect(forwarded).not.toContain('t0ps3cret');
});

test('an audited completion is returned as a buffered Chat Completions stream', async () => {
  const order: string[] = [];
  const proxy = createAgentModelProxy({
    agent: 'fixture-agent',
    model: 'fixture-model',
    system: 'trusted instruction',
    allowedTools: [],
    maxOutputTokens: 512,
    reserve: async () => ({ id: 'lease-1' }),
    complete: async () => ({
      model: 'fixture-model',
      content: 'done',
      toolCalls: [],
      finishReason: 'stop',
      usage: { input: 10, output: 4 },
    }),
    settle: async () => {
      order.push('settle');
      return true;
    },
    audit: async (event) => {
      order.push('audit');
      return { id: event.id, status: event.status };
    },
  });
  const result = await proxy({
    model: 'fixture-model',
    stream: true,
    max_tokens: 128,
    messages: [{ role: 'user', content: 'hello' }],
    tools: [],
    stream_options: { include_usage: true },
  });
  expect(result.status).toBe('ok');
  if (result.status !== 'ok') throw new Error('completion was withheld');
  expect(order).toEqual(['settle', 'audit']);
  expect(result.events).toContain('"content":"done"');
  expect(result.events).toContain('"finish_reason":"stop"');
  expect(result.events).toContain('"prompt_tokens":10');
  expect(result.events).toEndWith('data: [DONE]\n\n');
});

test('an ambiguous model timeout locks the proxy and records unknown usage', async () => {
  let reservations = 0;
  let usage: unknown = 'not-settled';
  let providerSignal: AbortSignal | undefined;
  const proxy = createAgentModelProxy({
    agent: 'fixture-agent',
    model: 'fixture-model',
    system: 'trusted instruction',
    allowedTools: [],
    maxOutputTokens: 512,
    timeoutMs: 25,
    reserve: async () => {
      reservations++;
      return { id: 'lease-1' };
    },
    complete: async (_request, signal) => {
      providerSignal = signal;
      return new Promise(() => {});
    },
    settle: async (_id, value) => {
      usage = value;
      return true;
    },
    audit: async (event) => ({ id: event.id, status: event.status }),
  });
  const request = {
    model: 'fixture-model',
    stream: true,
    max_tokens: 128,
    messages: [{ role: 'user', content: 'hello' }],
    tools: [],
  };
  expect(await proxy(request)).toEqual({ status: 'unavailable' });
  expect(providerSignal?.aborted).toBe(true);
  expect(usage).toBeNull();
  expect(await proxy(request)).toEqual({ status: 'unavailable' });
  expect(reservations).toBe(1);
});
