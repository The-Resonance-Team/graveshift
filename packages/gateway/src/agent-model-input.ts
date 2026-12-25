import { redact } from '@graveshift/redactor';
import { z } from 'zod';

const Tool = z
  .object({
    type: z.literal('function'),
    function: z
      .object({
        name: z.string().min(1).max(128),
        description: z.string().max(16_384).optional(),
        parameters: z.record(z.string(), z.unknown()),
      })
      .strict(),
  })
  .strict();
const Message = z
  .object({
    role: z.enum(['system', 'user', 'assistant', 'tool']),
    content: z.string().max(1_048_576).nullable().optional(),
    tool_call_id: z.string().min(1).max(256).optional(),
    tool_calls: z
      .array(
        z
          .object({
            id: z.string().min(1).max(256),
            type: z.literal('function'),
            function: z
              .object({ name: z.string().min(1).max(128), arguments: z.string().max(262_144) })
              .strict(),
          })
          .strict(),
      )
      .max(32)
      .optional(),
  })
  .strict();
export const AgentRequestSchema = z
  .object({
    model: z.string().min(1).max(200),
    stream: z.literal(true),
    max_tokens: z.number().int().positive(),
    messages: z.array(Message).min(1).max(200),
    tools: z.array(Tool).max(32).default([]),
    stream_options: z.object({ include_usage: z.boolean() }).strict().optional(),
  })
  .strict();

export type AgentRequest = z.infer<typeof AgentRequestSchema>;

export function validAgentTranscript(request: AgentRequest, allowed: ReadonlySet<string>): boolean {
  const pending = new Set<string>();
  const seen = new Set<string>();
  const names = request.tools.map((tool) => tool.function.name);
  if (new Set(names).size !== names.length || names.some((name) => !allowed.has(name)))
    return false;
  for (const message of request.messages) {
    if (message.role === 'assistant') {
      if (message.tool_call_id !== undefined || pending.size > 0 || message.content === undefined)
        return false;
      for (const call of message.tool_calls ?? []) {
        if (!allowed.has(call.function.name) || seen.has(call.id) || redact(call.id) !== call.id)
          return false;
        seen.add(call.id);
        pending.add(call.id);
      }
    } else if (message.role === 'tool') {
      if (
        typeof message.content !== 'string' ||
        message.tool_calls !== undefined ||
        message.tool_call_id === undefined ||
        !pending.delete(message.tool_call_id)
      )
        return false;
    } else if (
      typeof message.content !== 'string' ||
      message.tool_calls !== undefined ||
      message.tool_call_id !== undefined ||
      pending.size > 0
    )
      return false;
  }
  return pending.size === 0;
}

export function redactTree(value: unknown, hideFields = false): unknown {
  let nodes = 0;
  function visit(entry: unknown, depth: number): unknown {
    if (++nodes > 50_000 || depth > 32) throw new Error('agent request is too complex');
    if (typeof entry === 'string') return redact(entry);
    if (entry === null || typeof entry === 'boolean' || typeof entry === 'number') return entry;
    if (Array.isArray(entry)) return entry.map((item) => visit(item, depth + 1));
    if (typeof entry !== 'object') throw new Error('invalid agent request');
    return Object.fromEntries(
      Object.entries(entry).map(([key, item]) => {
        if (redact(key) !== key || ['__proto__', 'constructor', 'prototype'].includes(key)) {
          throw new Error('unsafe agent request key');
        }
        if (
          hideFields &&
          /password|passwd|secret|credential|api[_-]?key|access[_-]?token|private[_-]?key/i.test(
            key,
          )
        ) {
          return [key, '[REDACTED:field]'];
        }
        return [key, visit(item, depth + 1)];
      }),
    );
  }
  return visit(value, 0);
}

export function redactArguments(text: string): string {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('invalid tool arguments');
  }
  return JSON.stringify(redactTree(value, true));
}

export function redactToolResult(text: string): string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return redact(text);
  }
  return typeof value === 'object' && value !== null
    ? JSON.stringify(redactTree(value, true))
    : redact(text);
}
