export const DEFAULT_HOST_ROUTE = '/app/bookings';

/**
 * Validates a `returnTo` value before navigating to it after signin. Only
 * internal host routes are allowed, so a crafted signin link can't send the
 * host to another site (`//evil.test`, `https://…`) or into a public flow.
 */
export function safeReturnTo(value: string | null): string {
  if (!value?.startsWith('/') || value.startsWith('//')) {
    return DEFAULT_HOST_ROUTE;
  }

  const base = 'http://hostomat.invalid';
  let url: URL;

  try {
    url = new URL(value, base);
  } catch {
    return DEFAULT_HOST_ROUTE;
  }

  if (url.origin !== base) return DEFAULT_HOST_ROUTE;
  if (url.pathname !== '/app' && !url.pathname.startsWith('/app/')) {
    return DEFAULT_HOST_ROUTE;
  }

  return `${url.pathname}${url.search}`;
}
