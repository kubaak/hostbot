export const DEFAULT_RETURN_TO = '/app';
const MAX_RETURN_TO_LENGTH = 2000;

/**
 * Accepts only a same-origin relative path. Anything else falls back to the
 * default so the post-login redirect can never leave the SPA origin.
 */
export function sanitizeReturnTo(value: unknown): string {
  if (typeof value !== 'string') {
    return DEFAULT_RETURN_TO;
  }

  if (
    value.length === 0 ||
    value.length > MAX_RETURN_TO_LENGTH ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.startsWith('/\\') ||
    // eslint-disable-next-line no-control-regex
    /[\\\u0000-\u001f\u007f]/.test(value)
  ) {
    return DEFAULT_RETURN_TO;
  }

  return value;
}
