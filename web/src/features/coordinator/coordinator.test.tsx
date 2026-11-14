import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoordinatorBooking } from '@/api/types';
import { routes } from '@/app/routes';
import { createQueryClient } from '@/app/query-client';
import { json, mockApi, nestError } from '@/test/mock-api';
import { renderApp } from '@/test/render-app';
import {
  captureCoordinatorInvitation,
  clearCoordinatorInvitation,
} from './coordinator-session';

const bookingId = 'b'.repeat(24);
const firstGuest = '1'.repeat(24);
const secondGuest = '2'.repeat(24);

const booking: CoordinatorBooking = {
  bookingId,
  accommodationName: 'River Loft',
  checkIn: '2030-01-01',
  checkOut: '2030-01-03',
  guestCount: 2,
  submittedGuestCount: 1,
  guestRegistrations: [
    { id: firstGuest, status: 'submitted', hasActiveLink: true },
    { id: secondGuest, status: 'pending', hasActiveLink: false },
  ],
};

const slotPath = (guestId: string, action: 'token' | 'access') =>
  `/public/coordinator/guests/${guestId}/${action}` as const;

afterEach(() => {
  clearCoordinatorInvitation();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function slot(name: string) {
  return screen
    .getByRole('heading', { level: 3, name })
    .closest('li') as HTMLElement;
}

describe('Coordinator page', () => {
  it('scrubs the fragment before exchange, exchanges once under StrictMode and moves to the booking route', async () => {
    window.history.replaceState(
      null,
      '',
      '/coordinator#token=private-coordinator',
    );
    captureCoordinatorInvitation();
    expect(window.location.hash).toBe('');

    const exchange = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        expect(window.location.hash).toBe('');
        if (url.endsWith('/sessions/coordinator')) {
          exchange(init);
          return Promise.resolve(new Response(JSON.stringify({ bookingId })));
        }
        return Promise.resolve(new Response(JSON.stringify(booking)));
      }),
    );

    const client = createQueryClient();
    const router = createMemoryRouter(routes, {
      initialEntries: ['/coordinator'],
    });
    render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    );

    expect(
      await screen.findByRole('heading', { name: 'River Loft' }),
    ).toBeInTheDocument();
    expect(exchange).toHaveBeenCalledTimes(1);
    expect(exchange.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: { Authorization: 'Bearer private-coordinator' },
    });
    expect(router.state.location.pathname).toBe(`/coordinator/${bookingId}`);
    expect(screen.getByText('1 of 2 guests submitted')).toBeInTheDocument();
  });

  it('shows anonymous slots with their link state', async () => {
    mockApi({ 'GET /public/coordinator/booking': () => json(booking) });
    renderApp(`/coordinator/${bookingId}`);

    const first = await screen.findByRole('heading', {
      level: 3,
      name: 'Guest 1',
    });
    expect(first).toBeInTheDocument();
    expect(within(slot('Guest 1')).getByText('Submitted')).toBeInTheDocument();
    expect(
      within(slot('Guest 1')).getByText('Link active'),
    ).toBeInTheDocument();
    expect(
      within(slot('Guest 1')).getByRole('button', {
        name: 'Create replacement link',
      }),
    ).toBeInTheDocument();
    expect(
      within(slot('Guest 1')).getByRole('button', {
        name: 'Revoke guest link',
      }),
    ).toBeInTheDocument();

    expect(within(slot('Guest 2')).getByText('Pending')).toBeInTheDocument();
    expect(
      within(slot('Guest 2')).getByText('No active link'),
    ).toBeInTheDocument();
    expect(
      within(slot('Guest 2')).queryByRole('button', {
        name: 'Revoke guest link',
      }),
    ).not.toBeInTheDocument();
  });

  it('requires an invitation on the bare route and never reads an existing cookie', async () => {
    const api = mockApi({});
    renderApp('/coordinator');

    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();
    expect(api.requests).toHaveLength(0);
  });

  it('treats a cookie for a different booking as unavailable', async () => {
    mockApi({
      'GET /public/coordinator/booking': () =>
        json({ ...booking, bookingId: 'c'.repeat(24) }),
    });
    renderApp(`/coordinator/${bookingId}`);

    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();
    expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
  });

  it('shows the unavailable notice when the exchange is rejected', async () => {
    window.history.replaceState(null, '', '/coordinator#token=revoked');
    captureCoordinatorInvitation();
    mockApi({
      'POST /public/sessions/coordinator': () =>
        nestError(404, 'Registration not found'),
    });
    renderApp('/coordinator');

    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();
  });

  it('issues a guest link, shows it once and refreshes the slot', async () => {
    let current = booking;
    const api = mockApi({
      'GET /public/coordinator/booking': () => json(current),
      [`POST ${slotPath(secondGuest, 'token')}`]: () => {
        current = {
          ...booking,
          guestRegistrations: booking.guestRegistrations.map((value) =>
            value.id === secondGuest
              ? { ...value, hasActiveLink: true }
              : value,
          ),
        };
        return json({ guestToken: 'fresh-guest-token' });
      },
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );

    expect(
      await within(slot('Guest 2')).findByRole('textbox', {
        name: 'Guest link',
      }),
    ).toHaveValue(`${window.location.origin}/guest#token=fresh-guest-token`);
    await waitFor(() =>
      expect(
        within(slot('Guest 2')).getByText('Link active'),
      ).toBeInTheDocument(),
    );
    expect(
      api.requests.filter((request) => request.method === 'POST'),
    ).toHaveLength(1);
  });

  it('confirms before replacing an active link', async () => {
    const api = mockApi({
      'GET /public/coordinator/booking': () => json(booking),
      [`POST ${slotPath(firstGuest, 'token')}`]: () =>
        json({ guestToken: 'replacement' }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 1' });
    await user.click(
      within(slot('Guest 1')).getByRole('button', {
        name: 'Create replacement link',
      }),
    );
    expect(
      api.requests.filter((request) => request.method === 'POST'),
    ).toHaveLength(0);
    await user.click(
      within(slot('Guest 1')).getByRole('button', { name: 'Yes, replace' }),
    );

    expect(
      await within(slot('Guest 1')).findByRole('textbox', {
        name: 'Guest link',
      }),
    ).toHaveValue(`${window.location.origin}/guest#token=replacement`);
  });

  it('keeps the page when a revoke 404s but the booking is still readable', async () => {
    mockApi({
      'GET /public/coordinator/booking': () => json(booking),
      [`DELETE ${slotPath(firstGuest, 'access')}`]: () =>
        nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 1' });
    await user.click(
      within(slot('Guest 1')).getByRole('button', {
        name: 'Revoke guest link',
      }),
    );
    await user.click(
      within(slot('Guest 1')).getByRole('button', { name: 'Yes, revoke' }),
    );

    expect(
      await within(slot('Guest 1')).findByText(
        /This guest has no active link to revoke/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/This coordinator link is unavailable/),
    ).not.toBeInTheDocument();
  });

  it('shows the unavailable notice when a write 404s and the booking read fails too', async () => {
    let accessValid = true;
    mockApi({
      'GET /public/coordinator/booking': () =>
        accessValid ? json(booking) : nestError(404, 'Registration not found'),
      [`POST ${slotPath(secondGuest, 'token')}`]: () => {
        accessValid = false;
        return nestError(404, 'Registration not found');
      },
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );

    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();
    expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
  });

  it('ends the session and drops the cached booking', async () => {
    const api = mockApi({
      'GET /public/coordinator/booking': () => json(booking),
      'DELETE /public/sessions/coordinator': () => ({ status: 204 }),
    });
    const { user, queryClient } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { name: 'River Loft' });
    await user.click(
      screen.getByRole('button', { name: 'End coordinator session' }),
    );

    expect(
      await screen.findByText(/Coordinator session ended/),
    ).toBeInTheDocument();
    expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        api.requests.some(
          (request) =>
            request.method === 'DELETE' &&
            request.path === '/public/sessions/coordinator',
        ),
      ).toBe(true),
    );
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .filter((query) => query.queryKey[0] === 'coordinator')
        .every((query) => query.state.data === undefined),
    ).toBe(true);
  });
});
