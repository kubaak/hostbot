import { useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { isApiError } from '@/api/errors';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { safeReturnTo } from '@/lib/safe-return-to';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { useCompleteGoogleSignIn } from './api';

/** Landing page of the Google redirect: the session cookie is already set. */
export function GoogleCompletePage() {
  const text = strings.auth.google;
  useDocumentTitle(strings.auth.signIn.title);

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = safeReturnTo(searchParams.get('returnTo'));
  const complete = useCompleteGoogleSignIn();
  const { mutate } = complete;
  // StrictMode runs effects twice; the handoff must announce only once.
  const started = useRef(false);

  const run = () =>
    mutate(undefined, {
      onSuccess: () => {
        void navigate(returnTo, { replace: true });
      },
      onError: (error) => {
        if (isApiError(error, 'unauthorized')) {
          void navigate('/signin?error=google', { replace: true });
        }
      },
    });

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (complete.isError && !isApiError(complete.error, 'unauthorized')) {
    return <ErrorState error={complete.error} onRetry={run} />;
  }

  return <LoadingState label={text.completing} />;
}
