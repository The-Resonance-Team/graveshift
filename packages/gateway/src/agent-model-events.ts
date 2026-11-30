export interface ProxyCompletion {
  readonly model: string;
  readonly content: string | null;
  readonly toolCalls: readonly {
    readonly id: string;
    readonly name: string;
    readonly arguments: string;
  }[];
  readonly finishReason: 'stop' | 'tool_calls' | 'length';
  readonly usage: { readonly input: number; readonly output: number };
}

export function agentModelEvents(result: ProxyCompletion, includeUsage: boolean): string {
  const id = `chatcmpl-${crypto.randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);
  const base = { id, object: 'chat.completion.chunk', created, model: result.model };
  const toolCalls = result.toolCalls.map((call, index) => ({
    index,
    id: call.id,
    type: 'function',
    function: { name: call.name, arguments: call.arguments },
  }));
  const chunks: unknown[] = [
    {
      ...base,
      choices: [
        {
          index: 0,
          delta: {
            role: 'assistant',
            content: result.content,
            ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
          },
          finish_reason: null,
        },
      ],
    },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: result.finishReason }] },
  ];
  if (includeUsage)
    chunks.push({
      ...base,
      choices: [],
      usage: {
        prompt_tokens: result.usage.input,
        completion_tokens: result.usage.output,
        total_tokens: result.usage.input + result.usage.output,
      },
    });
  const events =
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
  if (Buffer.byteLength(events) > 8 * 1024 * 1024) throw new Error('agent response is too large');
  return events;
}
