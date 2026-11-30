import { expect, test } from 'bun:test';
import { MockLanguageModelV4 } from 'ai/test';

import { createAgentModelProxy } from './agent-model-proxy';
import { agentSdkCompletion } from './agent-model-sdk';

test('a model response passes through reservation, settlement and audit before release', async () => {
  const calls: string[] = [];
  const model = new MockLanguageModelV4({
    modelId: 'fixture-model',
    doGenerate: async () => {
      calls.push('model');
      return {
        content: [{ type: 'text', text: 'approved response' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 4, text: 4, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  const proxy = createAgentModelProxy({
    agent: 'fixture-agent',
    model: 'fixture-model',
    system: 'trusted instruction',
    allowedTools: [],
    maxOutputTokens: 512,
    reserve: async () => {
      calls.push('reserve');
      return { id: 'lease-1' };
    },
    complete: agentSdkCompletion(model, 'fixture-model'),
    settle: async (_id, usage) => {
      calls.push(`settle:${usage?.input}:${usage?.output}`);
      return true;
    },
    audit: async (event) => {
      calls.push('audit');
      return { id: event.id, status: event.status };
    },
  });
  const result = await proxy({
    model: 'fixture-model',
    stream: true,
    max_tokens: 128,
    messages: [{ role: 'user', content: 'hello' }],
    tools: [],
  });
  expect(result.status).toBe('ok');
  if (result.status !== 'ok') throw new Error('response withheld');
  expect(result.events).toContain('approved response');
  expect(calls).toEqual(['reserve', 'model', 'settle:10:4', 'audit']);
});

test('missing model usage blocks the response and records unknown spend', async () => {
  let settled: unknown = 'unsettled';
  const model = new MockLanguageModelV4({
    modelId: 'fixture-model',
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'must not escape' }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: {
          total: undefined,
          noCache: undefined,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: undefined, text: undefined, reasoning: undefined },
      },
      warnings: [],
    }),
  });
  const proxy = createAgentModelProxy({
    agent: 'fixture-agent',
    model: 'fixture-model',
    system: 'trusted instruction',
    allowedTools: [],
    maxOutputTokens: 512,
    reserve: async () => ({ id: 'lease-1' }),
    complete: agentSdkCompletion(model, 'fixture-model'),
    settle: async (_id, usage) => {
      settled = usage;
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
  expect(settled).toBeNull();
  expect(await proxy(request)).toEqual({ status: 'unavailable' });
});

test('a model cannot be billed under a different model identity', () => {
  const model = new MockLanguageModelV4({ modelId: 'actual-model' });
  expect(() => agentSdkCompletion(model, 'priced-as-another-model')).toThrow();
});
