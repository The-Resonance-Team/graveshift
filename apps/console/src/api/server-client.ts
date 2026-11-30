import 'server-only';

import axios from 'axios';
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

function apiOrigin() {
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
  return url.origin;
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
  try {
    const response = await axios.request<unknown>({
      baseURL: apiOrigin(),
      url: path,
      method: input.method ?? 'GET',
      params: input.query === undefined ? undefined : Object.fromEntries(input.query),
      headers: {
        Accept: 'application/json',
        ...(input.token === undefined ? {} : { Authorization: `Bearer ${input.token}` }),
        ...(input.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      data: input.body,
      timeout: 10_000,
      validateStatus: () => true,
    });
    if (response.status >= 400) {
      throw new ApiError(response.status, 'The Graveshift API rejected the request');
    }
    return { data: schema.parse(response.data), status: response.status };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, 'The Graveshift API could not be reached');
  }
}
