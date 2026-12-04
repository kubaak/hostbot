import { describeError, isApiError } from '@/api/errors';
import { strings } from '@/locales';

/**
 * Text for a failed access call (issue or revoke). A 409 means a concurrent
 * save, which the generic "reload" advice doesn't fit here.
 */
export function describeAccessError(error: unknown): {
  summary: string;
  details: readonly string[];
} {
  if (isApiError(error, 'conflict')) {
    return { summary: strings.bookings.changedMeanwhile, details: [] };
  }

  return describeError(error);
}
