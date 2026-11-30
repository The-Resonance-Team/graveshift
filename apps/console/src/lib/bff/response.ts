import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { isTrustedMutation } from '../csrf';

export function noStore(response: NextResponse) {
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return response;
}

export function failure(status: number, message: string) {
  return noStore(NextResponse.json({ message }, { status }));
}

export function trustedRequest(request: NextRequest) {
  return isTrustedMutation({
    method: request.method,
    origin: request.headers.get('origin'),
    fetchSite: request.headers.get('sec-fetch-site'),
    requestOrigin: request.nextUrl.origin,
    configuredOrigin: process.env.GRAVESHIFT_CONSOLE_URL?.replace(/\/$/, '') ?? undefined,
  });
}

export async function readJson<T>(request: NextRequest, schema: z.ZodType<T>) {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > 32_768) throw new z.ZodError([]);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > 32_768) throw new z.ZodError([]);
  return schema.parse(JSON.parse(text));
}
