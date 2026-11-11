import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button-variants';
import { useDocumentTitle } from '@/lib/use-document-title';
import { DEFAULT_HOST_ROUTE } from '@/lib/safe-return-to';
import { strings } from '@/locales';

export function NotFoundPage() {
  useDocumentTitle(strings.notFound.title);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-3 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        {strings.notFound.title}
      </h1>
      <p className="text-stone-600">{strings.notFound.description}</p>
      <Link to={DEFAULT_HOST_ROUTE} className={buttonVariants()}>
        {strings.notFound.action}
      </Link>
    </main>
  );
}
