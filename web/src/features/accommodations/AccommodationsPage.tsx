import { Link, useLocation } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button-variants';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { useAccommodations } from './api';

/** Set by the create page so this page can confirm the new accommodation. */
export interface AccommodationsLocationState {
  createdName?: string;
}

export function AccommodationsPage() {
  const text = strings.accommodations;
  useDocumentTitle(text.title);

  const accommodations = useAccommodations();
  const locationState = useLocation()
    .state as AccommodationsLocationState | null;

  const addLink = (
    <Link to="/app/accommodations/new" className={buttonVariants()}>
      {text.add}
    </Link>
  );

  return (
    <>
      <PageHeader title={text.title} actions={addLink} />

      {locationState?.createdName && (
        <Alert
          variant="success"
          title={text.created(locationState.createdName)}
          className="mb-4"
        />
      )}

      {accommodations.isPending ? (
        <LoadingState />
      ) : accommodations.isError ? (
        <ErrorState
          error={accommodations.error}
          onRetry={() => void accommodations.refetch()}
        />
      ) : accommodations.data.length === 0 ? (
        <EmptyState
          title={text.emptyTitle}
          description={text.emptyDescription}
          action={addLink}
        />
      ) : (
        <>
          {/* Table from sm up, cards below. */}
          <div className="hidden overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm sm:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {text.columns.name}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {text.columns.address}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {text.columns.timeZone}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {accommodations.data.map((accommodation) => (
                  <tr key={accommodation.id}>
                    <td className="px-4 py-3 font-medium">
                      {accommodation.name}
                    </td>
                    <td className="px-4 py-3 text-stone-700">
                      {accommodation.address ?? (
                        <span className="text-stone-500">{text.noAddress}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-stone-700">
                      {accommodation.timeZone}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="flex flex-col gap-3 sm:hidden">
            {accommodations.data.map((accommodation) => (
              <li
                key={accommodation.id}
                className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm"
              >
                <p className="font-medium">{accommodation.name}</p>
                <p className="mt-1 text-sm text-stone-700">
                  {accommodation.address ?? text.noAddress}
                </p>
                <p className="mt-1 text-sm text-stone-600">
                  {accommodation.timeZone}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
