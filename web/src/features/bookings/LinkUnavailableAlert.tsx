import { isApiError } from '@/api/errors';
import { Alert } from '@/components/ui/alert';
import { strings } from '@/locales';
import { describeAccessError } from '@/api/access-errors';

/**
 * Failure of a link-issuing call. The API answers 404 when the booking is
 * closed or the check-in deadline has passed, which is not "booking not
 * found", so it gets its own explanation.
 */
export function IssueLinkError({ error }: { error: unknown }) {
  if (isApiError(error, 'notFound')) {
    return (
      <Alert
        variant="error"
        title={strings.bookings.linkUnavailable.title}
        details={[strings.bookings.linkUnavailable.description]}
      />
    );
  }

  const { summary, details } = describeAccessError(error);

  return <Alert variant="error" title={summary} details={details} />;
}
