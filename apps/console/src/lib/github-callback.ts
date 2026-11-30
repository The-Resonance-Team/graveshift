export const GITHUB_PROJECT_COOKIE_NAMES = {
  production: '__Host-graveshift-github-project',
  development: 'graveshift-github-project',
} as const;

export function githubProjectCookieName(isProduction: boolean) {
  return isProduction
    ? GITHUB_PROJECT_COOKIE_NAMES.production
    : GITHUB_PROJECT_COOKIE_NAMES.development;
}

export function githubProjectCookieOptions(isProduction: boolean) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 600,
  };
}
