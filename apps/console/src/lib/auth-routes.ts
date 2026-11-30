export const PUBLIC_PATHS = ['/', '/sign-in', '/register'] as const;

export function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function safeNextPath(value: string | undefined) {
  if (value === undefined || !value.startsWith('/') || value.startsWith('//')) return null;
  const pathname = value.split('?')[0];
  if (pathname === '/sign-in' || pathname === '/register') return null;
  return value;
}
