import { generateText } from 'ai';

import type { LanguageModel, ModelMessage } from 'ai';
import type { AgentModelProxyOptions } from './agent-model-proxy';

// Text-only until tool schemas and provider usage have passed independent qualification.
export function agentSdkCompletion(
  model: Exclude<LanguageModel, string>,
  modelId: string,
): AgentModelProxyOptions['complete'] {
  if (model.modelId !== modelId) throw new Error('agent model identity mismatch');
  return async ({ system, input }, signal) => {
    if (input.tools.length > 0) throw new Error('agent tools are not qualified');
    const messages: ModelMessage[] = input.messages.map((message) => {
      if (
        (message.role !== 'user' && message.role !== 'assistant') ||
        typeof message.content !== 'string' ||
        message.tool_calls !== undefined ||
        message.tool_call_id !== undefined
      )
        throw new Error('agent transcript is not qualified');
      return { role: message.role, content: message.content };
    });
    const result = await generateText({
      model,
      instructions: system,
      messages,
      maxOutputTokens: input.max_tokens,
      maxRetries: 0,
      abortSignal: signal,
    });
    if (result.finishReason !== 'stop' && result.finishReason !== 'length') {
      throw new Error('agent model finish is not qualified');
    }
    return {
      model: modelId,
      content: result.text,
      toolCalls: [],
      finishReason: result.finishReason,
      usage: { input: result.usage.inputTokens, output: result.usage.outputTokens },
    };
  };
}
