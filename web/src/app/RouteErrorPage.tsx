import { isRouteErrorResponse, useRouteError } from 'react-router';
import { Button } from '@/components/ui/button';
import { strings } from '@/locales';
import { NotFoundPage } from './NotFoundPage';

/**
 * Catches render errors and failed lazy route loads, which typically happen
 * when a deploy replaces the chunk files an open tab still points to.
 */
export function RouteErrorPage() {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 404) {
    return <NotFoundPage />;
  }

  return (
    <main
      role="alert"
      className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-3 px-6"
    >
      <h1 className="text-2xl font-semibold tracking-tight">
        {strings.routeError.title}
      </h1>
      <p className="text-stone-600">{strings.routeError.description}</p>
      <Button onClick={() => window.location.reload()}>
        {strings.routeError.action}
      </Button>
    </main>
  );
}
