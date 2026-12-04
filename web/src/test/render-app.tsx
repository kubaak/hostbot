import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { Host } from '@/api/types';
import { createQueryClient } from '@/app/query-client';
import { routes } from '@/app/routes';

export const testHost: Host = {
  id: '6877bc22d42d9bdc133e78a1',
  email: 'host@hostomat.test',
  displayName: 'Test Host',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

/**
 * Renders the real route table at `path`, with the app's own query client so
 * the central 401 handling is exercised too. `strict` adds StrictMode, as in
 * the real entry point, which replays effects.
 */
export function renderApp(path: string, { strict = false } = {}) {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });

  const user = userEvent.setup();

  const app = (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  render(strict ? <StrictMode>{app}</StrictMode> : app);

  return { user, router, queryClient };
}
