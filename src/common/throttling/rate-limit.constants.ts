const ONE_MINUTE_MS = 60_000;

/**
 * Named explicitly because `@Throttle()` overrides match throttlers by name.
 * The library falls back to 'default' for unnamed throttlers, but relying on
 * that would silently break AUTH_RATE_LIMIT if the throttler were renamed.
 */
export const DEFAULT_THROTTLER = 'default';

/** Applies to every route guarded by ThrottlerGuard, per client IP and route. */
export const DEFAULT_RATE_LIMIT = {
  name: DEFAULT_THROTTLER,
  limit: 60,
  ttl: ONE_MINUTE_MS,
};

/** Stricter limit for credential endpoints, which are password-guessing targets. */
export const AUTH_RATE_LIMIT = {
  [DEFAULT_THROTTLER]: {
    limit: 10,
    ttl: ONE_MINUTE_MS,
  },
};
