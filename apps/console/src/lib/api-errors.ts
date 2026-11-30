const statusMessages: Record<number, string> = {
  401: 'Sign in again to continue.',
  403: 'You do not have access to this Organization or Project.',
  404: 'The requested resource was not found.',
  409: 'That name or slug is already used. Choose another value.',
  422: 'Check the submitted values and try again.',
  429: 'Too many requests. Try again shortly.',
};

function errorStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) return null;
  const status = (error as { status: unknown }).status;
  return typeof status === 'number' && Number.isInteger(status) ? status : null;
}

/** One status-to-message map for every console surface that renders an API error. */
export function apiErrorMessage(
  error: unknown,
  fallback: string,
  overrides: Partial<Record<number, string>> = {},
): string {
  const status = errorStatus(error);
  if (status === null) return fallback;
  return overrides[status] ?? statusMessages[status] ?? fallback;
}
