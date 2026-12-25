import { useEffect, useRef, type ReactNode } from 'react';
import { isPublicAccessLost } from '@/api/errors';
import { useDocumentTitle } from '@/lib/use-document-title';
import { useNoReferrer } from '@/lib/use-no-referrer';
import { BrandLogo } from './BrandLogo';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { ErrorState, LoadingState } from './ui/states';

export function PublicSessionPage({
  text,
  session,
  unavailable,
  confirmed = false,
  wide = false,
  children,
}: {
  text: { title: string; ended: string; end: string };
  session: {
    ended: boolean;
    ending: boolean;
    endError: unknown;
    endSession: () => Promise<void>;
  };
  unavailable: boolean;
  confirmed?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  useDocumentTitle(text.title);
  useNoReferrer();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [session.ended, unavailable, confirmed]);

  return (
    <main
      id="main-content"
      className={`mx-auto flex min-h-screen ${wide ? 'max-w-2xl' : 'max-w-xl'} flex-col gap-6 px-4 py-8`}
    >
      <header>
        <p className="mb-3 text-base">
          <BrandLogo />
        </p>
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">
          {text.title}
        </h1>
      </header>
      {session.ended ? (
        <>
          <Alert title={text.ended} />
          {session.endError && (
            <ErrorState
              error={session.endError}
              onRetry={() => void session.endSession()}
            />
          )}
        </>
      ) : (
        <>
          {children}
          <Button
            variant="secondary"
            pending={session.ending}
            className={wide ? 'self-start' : undefined}
            onClick={() => void session.endSession()}
          >
            {text.end}
          </Button>
        </>
      )}
    </main>
  );
}

/**
 * What a public page shows before its context is available: the uniform
 * notice for lost access (whatever the cause), a retryable error, or loading.
 */
export function PublicAccessStatus({
  text,
  error,
  onRetry,
}: {
  text: { unavailable: string; unavailableDetail: string };
  error: unknown;
  onRetry: () => void;
}) {
  if (isPublicAccessLost(error)) {
    return (
      <Alert
        variant="error"
        title={text.unavailable}
        details={[text.unavailableDetail]}
      />
    );
  }
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  return <LoadingState />;
}
