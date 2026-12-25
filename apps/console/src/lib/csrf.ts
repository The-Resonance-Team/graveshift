export function isTrustedMutation(input: {
  method: string;
  origin: string | null;
  fetchSite: string | null;
  requestOrigin: string;
  configuredOrigin?: string | undefined;
}) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(input.method.toUpperCase())) return true;
  if (input.origin === null) return false;
  if (input.fetchSite !== null && input.fetchSite !== 'same-origin') return false;
  return [input.requestOrigin, input.configuredOrigin].includes(input.origin);
}
