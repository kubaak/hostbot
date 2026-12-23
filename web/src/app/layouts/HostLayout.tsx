import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { queryKeys } from '@/api/query-keys';
import type { Host } from '@/api/types';
import { BrandLogo } from '@/components/BrandLogo';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { useHostSession, useSignOut } from '@/features/auth/api';
import { cn } from '@/lib/cn';
import { subscribeToHostSessionChanges } from '@/lib/host-session-channel';
import { strings } from '@/locales';
import { CurrentHostContext } from '../current-host';

/**
 * Shell for every /app route. Resolves the host session first: signed-out
 * visitors go to signin with a return path, and a 401 from any host request
 * lands back here through `endHostSession`.
 */
export function HostLayout() {
  const session = useHostSession();
  const location = useLocation();
  const queryClient = useQueryClient();

  // Recheck who is signed in as soon as another tab signs in or out.
  useEffect(
    () =>
      subscribeToHostSessionChanges(() => {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.hostSession,
        });
      }),
    [queryClient],
  );

  // Once a session has loaded, keep rendering it through failed background
  // rechecks (a network blip on focus): replacing the page with an error
  // would throw away whatever the host is typing.
  if (session.data === undefined) {
    if (session.isPending) return <LoadingState />;

    return (
      <div className="mx-auto max-w-md p-6">
        <ErrorState
          error={session.error}
          onRetry={() => void session.refetch()}
        />
      </div>
    );
  }

  if (session.data === null) {
    const returnTo = encodeURIComponent(location.pathname + location.search);

    return <Navigate to={`/signin?returnTo=${returnTo}`} replace />;
  }

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:shadow"
      >
        {strings.common.skipToContent}
      </a>
      <HostNavigation host={session.data} />
      <main id="main" className="min-w-0 px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-5xl">
          <CurrentHostContext value={session.data}>
            {/* Keyed by host so that switching accounts in another tab
                remounts the page: a draft typed as one host must not be
                submitted with the next host's cookie. */}
            <Outlet key={session.data.id} />
          </CurrentHostContext>
        </div>
      </main>
    </div>
  );
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary',
    isActive
      ? 'bg-primary-subtle text-teal-900'
      : 'text-stone-700 hover:bg-stone-200/60 hover:text-stone-900',
  );

/** A sidebar from the md breakpoint up, a compact top bar below it. */
function HostNavigation({ host }: { host: Host }) {
  const signOut = useSignOut();

  return (
    <header className="flex flex-col gap-3 border-b border-stone-200 bg-white px-4 py-3 md:sticky md:top-0 md:h-dvh md:border-r md:border-b-0 md:px-4 md:py-6">
      <div className="flex items-center justify-between gap-3 md:block">
        <p className="text-lg md:px-3">
          <BrandLogo />
        </p>
        <p className="truncate text-sm text-stone-600 md:mt-1 md:px-3">
          {host.displayName ?? host.email}
        </p>
      </div>

      <nav aria-label={strings.nav.label} className="md:mt-6 md:flex-1">
        <ul className="flex gap-1 md:flex-col">
          <li>
            <NavLink to="/app/accommodations" className={navLinkClass}>
              {strings.nav.accommodations}
            </NavLink>
          </li>
          <li>
            <NavLink to="/app/bookings" className={navLinkClass}>
              {strings.nav.bookings}
            </NavLink>
          </li>
        </ul>
      </nav>

      <div className="flex flex-col gap-2">
        {signOut.isError && (
          <p role="alert" className="text-sm text-red-700 md:px-3">
            {strings.nav.signOutFailed}
          </p>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          pending={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          {strings.nav.signOut}
        </Button>
      </div>
    </header>
  );
}
