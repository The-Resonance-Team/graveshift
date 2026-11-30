import { UNTRUSTED_SYSTEM_NOTE, wrapUntrusted } from '@graveshift/agents/untrusted';
import { redact } from '@graveshift/redactor';
import { z } from 'zod';

import { agentModelEvents } from './agent-model-events';
import { agentDeadline } from './agent-model-deadline';
import {
  AgentRequestSchema,
  redactArguments,
  redactToolResult,
  redactTree,
  validAgentTranscript,
} from './agent-model-input';
import type { AgentRequest } from './agent-model-input';
const Usage = z
  .object({ input: z.number().int().nonnegative(), output: z.number().int().nonnegative() })
  .strict();
const Completion = z
  .object({
    model: z.string().min(1),
    content: z.string().max(1_048_576).nullable(),
    toolCalls: z
      .array(
        z
          .object({
            id: z.string().min(1).max(256),
            name: z.string().min(1).max(128),
            arguments: z.string().max(262_144),
          })
          .strict(),
      )
      .max(32),
    finishReason: z.enum(['stop', 'tool_calls', 'length']),
    usage: Usage,
  })
  .strict();

type AgentUsage = z.infer<typeof Usage>;

export interface AgentModelProxyOptions {
  readonly agent: string;
  readonly model: string;
  readonly system: string;
  readonly allowedTools: readonly string[];
  readonly maxOutputTokens: number;
  readonly timeoutMs?: number;
  readonly phaseTimeoutMs?: number;
  // The reservation must be durable and shared with every model caller for this budget.
  readonly reserve: (
    request: { agent: string; model: string; requestBytes: number; maxOutputTokens: number },
    signal: AbortSignal,
  ) => Promise<unknown>;
  readonly complete: (
    request: { system: string; input: AgentRequest },
    signal: AbortSignal,
  ) => Promise<unknown>;
  readonly settle: (id: string, usage: AgentUsage | null, signal: AbortSignal) => Promise<boolean>;
  readonly audit: (
    event: { id: string; agent: string; status: 'completed' | 'unavailable' },
    signal: AbortSignal,
  ) => Promise<unknown>;
}

export function createAgentModelProxy(options: AgentModelProxyOptions) {
  const config = z
    .object({
      agent: z.string().min(1).max(200),
      model: z.string().min(1).max(200),
      system: z.string().min(1).max(262_144),
      allowedTools: z.array(z.string().min(1).max(128)).max(100),
      maxOutputTokens: z.number().int().positive().max(1_000_000),
    })
    .parse(options);
  const allowed = new Set(config.allowedTools);
  const timeoutMs = z
    .number()
    .int()
    .min(1)
    .max(120_000)
    .parse(options.timeoutMs ?? 30_000);
  const phaseTimeoutMs = z
    .number()
    .int()
    .min(1)
    .max(30_000)
    .parse(options.phaseTimeoutMs ?? 5000);
  let busy = false;
  let poisoned = false;
  return async (
    input: unknown,
    signal?: AbortSignal,
  ): Promise<
    { status: 'ok'; events: string } | { status: 'unavailable' | 'rejected' | 'busy' }
  > => {
    if (poisoned) return { status: 'unavailable' };
    if (busy) return { status: 'busy' };
    busy = true;
    let admissionStarted = false;
    try {
      const encoded = JSON.stringify(input);
      if (!encoded || Buffer.byteLength(encoded) > 2_097_152) return { status: 'rejected' };
      const request = AgentRequestSchema.parse(JSON.parse(encoded));
      if (
        request.model !== config.model ||
        request.max_tokens > config.maxOutputTokens ||
        !validAgentTranscript(request, allowed)
      ) {
        return { status: 'rejected' };
      }
      const sanitized: AgentRequest = AgentRequestSchema.parse(
        redactTree({
          ...request,
          messages: request.messages.map((message) => ({
            ...message,
            ...(typeof message.content === 'string' && message.role === 'system'
              ? { content: wrapUntrusted('agent_system', message.content) }
              : {}),
            ...(typeof message.content === 'string' && message.role === 'tool'
              ? { content: wrapUntrusted('tool_result', redactToolResult(message.content)) }
              : {}),
            ...(message.role === 'system' ? { role: 'user' as const } : {}),
            ...(message.tool_calls
              ? {
                  tool_calls: message.tool_calls.map((call) => ({
                    ...call,
                    function: {
                      ...call.function,
                      arguments: redactArguments(call.function.arguments),
                    },
                  })),
                }
              : {}),
          })),
        }),
      );
      if (
        sanitized.model !== request.model ||
        sanitized.tools.some(
          (tool, index) => tool.function.name !== request.tools[index]?.function.name,
        )
      )
        return { status: 'rejected' };
      admissionStarted = true;
      const lease = z
        .object({ id: z.string().min(1).max(200) })
        .strict()
        .parse(
          await agentDeadline(
            (phaseSignal) =>
              options.reserve(
                {
                  agent: config.agent,
                  model: config.model,
                  requestBytes: Buffer.byteLength(encoded),
                  maxOutputTokens: request.max_tokens,
                },
                phaseSignal,
              ),
            phaseTimeoutMs,
            signal,
          ),
        );
      const unavailable = async (unknownUsage: boolean) => {
        poisoned = true;
        if (unknownUsage) {
          await agentDeadline(
            (phaseSignal) => options.settle(lease.id, null, phaseSignal),
            phaseTimeoutMs,
          ).catch(() => false);
        }
        await agentDeadline(
          (phaseSignal) =>
            options.audit(
              { id: lease.id, agent: config.agent, status: 'unavailable' },
              phaseSignal,
            ),
          phaseTimeoutMs,
        ).catch(() => undefined);
      };
      let response: unknown;
      try {
        response = await agentDeadline(
          (phaseSignal) =>
            options.complete(
              {
                system: `${redact(config.system)}\n${UNTRUSTED_SYSTEM_NOTE}`,
                input: sanitized,
              },
              phaseSignal,
            ),
          timeoutMs,
          signal,
        );
      } catch {
        await unavailable(true);
        return { status: 'unavailable' };
      }
      const rawUsage = z.object({ usage: Usage }).safeParse(response);
      if (!rawUsage.success) {
        await unavailable(true);
        return { status: 'unavailable' };
      }
      const settled = await agentDeadline(
        (phaseSignal) => options.settle(lease.id, rawUsage.data.usage, phaseSignal),
        phaseTimeoutMs,
      ).catch(() => false);
      const parsed = Completion.safeParse(response);
      if (!settled || !parsed.success) {
        await unavailable(false);
        return { status: 'unavailable' };
      }
      const result = parsed.data;
      const requested = new Set(request.tools.map((tool) => tool.function.name));
      const ids = new Set(result.toolCalls.map((call) => call.id));
      if (
        result.model !== config.model ||
        result.usage.output > request.max_tokens ||
        !Number.isSafeInteger(result.usage.input + result.usage.output) ||
        ids.size !== result.toolCalls.length ||
        result.toolCalls.length > 0 !== (result.finishReason === 'tool_calls') ||
        result.toolCalls.some((call) => !allowed.has(call.name) || !requested.has(call.name))
      ) {
        await unavailable(false);
        return { status: 'unavailable' };
      }
      let events: string;
      try {
        events = agentModelEvents(
          {
            ...result,
            content: result.content === null ? null : redact(result.content),
            toolCalls: result.toolCalls.map((call) => ({
              ...call,
              arguments: redactArguments(call.arguments),
            })),
          },
          request.stream_options?.include_usage === true,
        );
      } catch {
        await unavailable(false);
        return { status: 'unavailable' };
      }
      z.object({ id: z.literal(lease.id), status: z.literal('completed') }).parse(
        await agentDeadline(
          (phaseSignal) =>
            options.audit({ id: lease.id, agent: config.agent, status: 'completed' }, phaseSignal),
          phaseTimeoutMs,
        ),
      );
      if (signal?.aborted) {
        poisoned = true;
        return { status: 'unavailable' };
      }
      return { status: 'ok', events };
    } catch {
      if (admissionStarted) poisoned = true;
      return { status: 'unavailable' };
    } finally {
      busy = false;
    }
  };
}
