import { strings } from '@/locales';

export type ApiErrorKind =
  | 'validation'
  | 'unauthorized'
  | 'notFound'
  | 'conflict'
  | 'rateLimited'
  | 'network'
  | 'server'
  | 'unknown';

/**
 * Every failed API call surfaces as an ApiError, so callers branch on `kind`
 * instead of raw status codes.
 */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  /** Server-provided messages; for validation errors, one per failed rule. */
  readonly messages: readonly string[];
  /** A machine-readable reason some 409s carry; see `ConflictCode`. */
  readonly code: string | undefined;

  constructor(
    kind: ApiErrorKind,
    status: number | null,
    messages: readonly string[] = [],
    code?: string,
  ) {
    super(messages[0] ?? kind);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.messages = messages;
    this.code = code;
  }

  static fromResponse(status: number, body: unknown): ApiError {
    return new ApiError(
      kindForStatus(status),
      status,
      readMessages(body),
      readCode(body),
    );
  }

  static network(): ApiError {
    return new ApiError('network', null);
  }
}

export function isApiError(
  error: unknown,
  kind?: ApiErrorKind,
): error is ApiError {
  return (
    error instanceof ApiError && (kind === undefined || error.kind === kind)
  );
}

/**
 * 409s the API tells apart from a concurrent change. Without a code, a 409
 * means "reload and try again".
 */
export type ConflictCode = 'DUPLICATE_DOCUMENT' | 'BOOKING_FULL';

export function isConflict(error: unknown, code: ConflictCode): boolean {
  return isApiError(error, 'conflict') && error.code === code;
}

/** A 409 from a concurrent change, which reloading resolves. */
export function isConcurrentChange(error: unknown): boolean {
  return isApiError(error, 'conflict') && error.code === undefined;
}

/**
 * Public (guest and coordinator) access failures are uniform: a 401 for a
 * missing credential, a 404 for any other reason. Both mean the link or
 * session no longer works.
 */
export function isPublicAccessLost(error: unknown): boolean {
  return isApiError(error, 'unauthorized') || isApiError(error, 'notFound');
}

function kindForStatus(status: number): ApiErrorKind {
  if (status === 400) return 'validation';
  if (status === 401) return 'unauthorized';
  if (status === 404) return 'notFound';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rateLimited';
  if (status >= 500) return 'server';
  return 'unknown';
}

/** Nest errors carry `message` as a string or, from validation, a string array. */
function readMessages(body: unknown): string[] {
  if (typeof body !== 'object' || body === null || !('message' in body)) {
    return [];
  }

  const { message } = body;

  if (typeof message === 'string') return [message];
  if (Array.isArray(message)) {
    return message.filter((item): item is string => typeof item === 'string');
  }

  return [];
}

function readCode(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('code' in body)) {
    return undefined;
  }

  return typeof body.code === 'string' ? body.code : undefined;
}

/**
 * User-facing description of an error. Server validation messages are shown
 * as-is because they name the rule that failed; other server messages can
 * describe internals, so those get a generic text.
 */
export function describeError(error: unknown): {
  summary: string;
  details: readonly string[];
} {
  if (!isApiError(error)) {
    return { summary: strings.errors.unknown, details: [] };
  }

  switch (error.kind) {
    case 'validation':
      return { summary: strings.errors.validation, details: error.messages };
    case 'network':
      return { summary: strings.errors.network, details: [] };
    case 'rateLimited':
      return { summary: strings.errors.rateLimited, details: [] };
    case 'conflict':
      if (error.code === 'DUPLICATE_DOCUMENT') {
        return { summary: strings.errors.duplicateDocument, details: [] };
      }
      if (error.code === 'BOOKING_FULL') {
        return { summary: strings.errors.bookingFull, details: [] };
      }
      return { summary: strings.errors.conflict, details: [] };
    case 'notFound':
      return { summary: strings.errors.notFound, details: [] };
    case 'server':
      return { summary: strings.errors.server, details: [] };
    default:
      return { summary: strings.errors.unknown, details: [] };
  }
}
