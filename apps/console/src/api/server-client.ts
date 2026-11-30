import 'server-only';

import { z } from 'zod';

export interface ApiResult<T> {
  data: T;
  status: number;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function apiBaseUrl() {
  const value = process.env.GRAVESHIFT_API_URL ?? 'http://127.0.0.1:3000';
  const url = new URL(value);
  if (
    url.username !== '' ||
    url.password !== '' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    !['http:', 'https:'].includes(url.protocol)
  ) {
    throw new Error('GRAVESHIFT_API_URL must be an HTTP(S) origin');
  }
  return url;
}

export async function apiRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  input: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string;
    body?: unknown;
    query?: URLSearchParams;
  } = {},
): Promise<ApiResult<T>> {
  if (!path.startsWith('/api/') || path.startsWith('//')) {
    throw new Error('API path must stay inside /api');
  }
  const url = new URL(path, apiBaseUrl());
  if (input.query !== undefined) url.search = input.query.toString();
  const headers = new Headers({ Accept: 'application/json' });
  if (input.token !== undefined) headers.set('Authorization', `Bearer ${input.token}`);
  if (input.body !== undefined) headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(url, {
      method: input.method ?? 'GET',
      headers,
      body: input.body === undefined ? null : JSON.stringify(input.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ApiError(502, 'The Graveshift API could not be reached');
  }

  const text = await response.text();
  let body: unknown = null;
  if (text !== '') {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!response.ok) throw new ApiError(response.status, 'The Graveshift API rejected the request');
  return { data: schema.parse(body), status: response.status };
}
