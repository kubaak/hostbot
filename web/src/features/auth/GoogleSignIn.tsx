import { strings } from '@/locales';

/**
 * Starts Google signin by full-page navigation: the API redirects on to
 * Google, so this must be a plain link rather than a fetch.
 */
export function GoogleSignIn({ returnTo }: { returnTo: string }) {
  const text = strings.auth.google;

  return (
    <>
      <a
        href={`/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`}
        className="inline-flex min-h-10 items-center justify-center rounded-md border border-stone-300 bg-white px-4 text-sm font-medium text-stone-900 hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {text.continue}
      </a>
      <div
        aria-hidden="true"
        className="flex items-center gap-3 text-xs uppercase text-stone-500 before:h-px before:flex-1 before:bg-stone-200 after:h-px after:flex-1 after:bg-stone-200"
      >
        {text.or}
      </div>
    </>
  );
}
