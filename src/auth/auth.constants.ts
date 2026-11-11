export const JWT_STRATEGY_NAME = 'jwt';
export const AUTH_COOKIE_NAME = 'hostomat_host_access';

export const GOOGLE_STATE_COOKIE_NAME = 'hostomat_google_oauth';
export const GOOGLE_STATE_COOKIE_PATH = '/api/auth/google';
export const GOOGLE_STATE_TTL_SECONDS = 600;
/** Distinguishes the OAuth state JWT from the session JWT (which has no aud). */
export const GOOGLE_STATE_AUDIENCE = 'hostomat-google-oauth-state';
/** HMAC label deriving the state-cookie signing secret from JWT_SECRET. */
export const GOOGLE_STATE_SECRET_LABEL = 'hostomat:google-oauth-state:v1';
export const GOOGLE_STATE_PURPOSE = 'google-oauth-state';
export const GOOGLE_FAILURE_REDIRECT = '/signin?error=google';
export const GOOGLE_COMPLETE_REDIRECT = '/signin/google/complete';
