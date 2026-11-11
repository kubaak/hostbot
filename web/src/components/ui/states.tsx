import type { ReactNode } from 'react';
import { describeError } from '@/api/errors';
import { strings } from '@/locales';
import { Alert } from './alert';
import { Button } from './button';
import { Spinner } from './spinner';

export function LoadingState({
  label = strings.common.loading,
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-3 py-12 text-stone-600"
    >
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const { summary, details } = describeError(error);

  return (
    <Alert variant="error" title={summary} details={details}>
      {onRetry && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-3"
          onClick={onRetry}
        >
          {strings.common.retry}
        </Button>
      )}
    </Alert>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-stone-300 bg-white px-6 py-12 text-center">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-stone-600">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
