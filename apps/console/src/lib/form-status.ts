export function errorStatusProps(message: string | undefined) {
  return message === undefined ? {} : { status: { type: 'error' as const, message } };
}
