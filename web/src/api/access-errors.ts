import { describeError, isConcurrentChange } from '@/api/errors';
import { strings } from '@/locales';

/**
 * Text for a failed access call (issue, revoke or release). A 409 without a
 * code means a concurrent save, which the generic "reload" advice doesn't
 * fit here.
 */
export function describeAccessError(error: unknown): {
  summary: string;
  details: readonly string[];
} {
  if (isConcurrentChange(error)) {
    return { summary: strings.bookings.changedMeanwhile, details: [] };
  }

  return describeError(error);
}
