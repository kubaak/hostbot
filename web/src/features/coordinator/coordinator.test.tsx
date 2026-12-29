import { StrictMode } from 'react';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { createBrowserRouter, createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoordinatorBooking } from '@/api/types';
import { routes } from '@/app/routes';
import { createQueryClient } from '@/app/query-client';
import { json, mockApi, nestError, type MockResponse } from '@/test/mock-api';
import { renderApp } from '@/test/render-app';
import { coordinatorInvitations } from './coordinator-session';

const bookingId = 'b'.repeat(24);
const firstGuest = '1'.repeat(24);
const secondGuest = '2'.repeat(24);

const booking: CoordinatorBooking = {
  bookingId,
  accommodationName: 'River Loft',
  leadGuest: {
    id: 'f'.repeat(24),
    firstName: 'Jana',
    lastName: 'Nováková',
    // Submitted, so the page opens on the overview; the wizard tests below
    // start from a pending lead guest.
    status: 'submitted',
    author: 'host',
    updatedAt: '2030-01-01T09:00:00.000Z',
  },
  checkIn: '2030-01-01',
  checkOut: '2030-01-03',
  // The lead guest, one registered guest, and room for one more.
  guestCount: 3,
  submittedGuestCount: 1,
  hasActiveGuestLink: false,
  guestRegistrations: [
    {
      id: firstGuest,
      author: 'guest',
      surname: 'Novak',
      givenNames: 'Jan',
      updatedAt: '2030-01-01T10:00:00.000Z',
    },
  ],
};

const linked: CoordinatorBooking = { ...booking, hasActiveGuestLink: true };

const guestLinkPath = '/public/coordinator/guest-link';
const releasePath = (guestId: string) =>
  `/public/coordinator/guests/${guestId}/registration` as const;

afterEach(() => {
  coordinatorInvitations.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function panel() {
  return screen
    .getByRole('heading', { level: 2, name: 'Guest link' })
    .closest('section') as HTMLElement;
}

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
    coordinatorInvitations.capture();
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
    // Records every DOM change, so even a notice shown for one commit counts.
    let flashedUnavailable = false;
    const observer = new MutationObserver(() => {
      if (document.body.textContent?.includes('link is unavailable')) {
        flashedUnavailable = true;
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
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
    observer.disconnect();
    expect(flashedUnavailable).toBe(false);
    expect(exchange).toHaveBeenCalledTimes(1);
    expect(exchange.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: { Authorization: 'Bearer private-coordinator' },
    });
    expect(router.state.location.pathname).toBe(`/coordinator/${bookingId}`);
    expect(screen.getByText('1 of 3 guests submitted')).toBeInTheDocument();
  });

  it('captures a new invitation when only the fragment changes on the unavailable page', async () => {
    window.history.replaceState(null, '', '/coordinator');
    const api = mockApi({
      'POST /public/sessions/coordinator': () => {
        expect(window.location.hash).toBe('');
        return json({ bookingId });
      },
      'GET /public/coordinator/booking': () => json(booking),
    });
    const router = createBrowserRouter(routes);
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    try {
      await screen.findByText(/This coordinator link is unavailable/);

      act(() => {
        window.location.hash = '#token=new-invitation';
      });

      expect(await screen.findByText('River Loft')).toBeInTheDocument();
      expect(window.location.hash).toBe('');
      expect(window.location.pathname).toBe(`/coordinator/${bookingId}`);
      expect(
        api.requests.filter((request) => request.method === 'POST'),
      ).toHaveLength(1);
    } finally {
      router.dispose();
    }
  });

  it('keeps the token out of router state when a link is pasted into the same tab', async () => {
    window.history.replaceState(null, '', '/coordinator');
    mockApi({
      'POST /public/sessions/coordinator': () => json({ bookingId }),
      'GET /public/coordinator/booking': () => json(booking),
    });
    const router = createBrowserRouter(routes);
    const hashes: string[] = [];
    const unsubscribe = router.subscribe((state) => {
      hashes.push(state.location.hash);
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    try {
      await screen.findByText(/This coordinator link is unavailable/);

      act(() => {
        window.location.hash = '#token=pasted-secret';
      });

      expect(await screen.findByText('River Loft')).toBeInTheDocument();
      expect(hashes.length).toBeGreaterThan(0);
      expect(hashes.some((hash) => hash.includes('pasted-secret'))).toBe(false);
    } finally {
      unsubscribe();
      router.dispose();
    }
  });

  it('uses a link pasted into the same tab after the session ended, once the cookie is cleared', async () => {
    window.history.replaceState(null, '', '/coordinator');
    const order: string[] = [];
    const api = mockApi({
      'POST /public/sessions/coordinator': () => {
        order.push('exchange');
        return json({ bookingId });
      },
      'DELETE /public/sessions/coordinator': () => {
        order.push('clear');
        return { status: 204 };
      },
      'GET /public/coordinator/booking': () => json(booking),
    });
    const router = createBrowserRouter(routes);
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    try {
      await screen.findByText(/This coordinator link is unavailable/);
      act(() => {
        screen.getByRole('button', { name: 'End coordinator session' }).click();
      });
      await screen.findByText(/Coordinator session ended/);

      act(() => {
        window.location.hash = '#token=second-link';
      });

      expect(await screen.findByText('River Loft')).toBeInTheDocument();
      expect(window.location.hash).toBe('');
      expect(window.location.pathname).toBe(`/coordinator/${bookingId}`);
      expect(order).toEqual(['clear', 'exchange']);
      expect(
        api.requests.filter((request) => request.method === 'POST'),
      ).toHaveLength(1);
    } finally {
      router.dispose();
    }
  });

  it('focuses the heading when an in-flight invitation exchange is rejected', async () => {
    window.history.replaceState(null, '', '/coordinator#token=rejected');
    coordinatorInvitations.capture();
    let finish!: (response: MockResponse) => void;
    mockApi({
      'POST /public/sessions/coordinator': () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    renderApp('/coordinator');
    const end = await screen.findByRole('button', {
      name: 'End coordinator session',
    });
    // The page focuses its heading on mount, in an effect that may run after
    // the button appears; move focus only once it has.
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 })).toHaveFocus(),
    );
    end.focus();
    expect(end).toHaveFocus();

    act(() => {
      finish(nestError(404, 'Registration not found'));
    });

    await screen.findByText(/This coordinator link is unavailable/);
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it.each(['generate', 'replace', 'revoke'] as const)(
    'ends the session while a guest link %s is in flight',
    async (action) => {
      let finish!: (response: MockResponse) => void;
      const api = mockApi({
        'GET /public/coordinator/booking': () =>
          json(action === 'generate' ? booking : linked),
        [`${action === 'revoke' ? 'DELETE' : 'POST'} ${guestLinkPath}`]: () =>
          new Promise<MockResponse>((resolve) => {
            finish = resolve;
          }),
        'DELETE /public/sessions/coordinator': () => ({ status: 204 }),
      });
      const { user } = renderApp(`/coordinator/${bookingId}`);
      await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
      const link = within(panel());
      const label =
        action === 'generate'
          ? 'Generate guest link'
          : action === 'replace'
            ? 'Create new guest link'
            : 'Revoke guest link';
      await user.click(link.getByRole('button', { name: label }));
      if (action !== 'generate') {
        await user.click(
          link.getByRole('button', {
            name: action === 'replace' ? 'Yes, create' : 'Yes, revoke',
          }),
        );
      }
      // A write that hangs must not keep the session open on a shared device.
      await user.click(
        screen.getByRole('button', { name: 'End coordinator session' }),
      );
      expect(
        await screen.findByText(/Coordinator session ended/),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(
          api.requests.filter(
            (request) => request.path === '/public/sessions/coordinator',
          ),
        ).toHaveLength(1),
      );

      // The late result is discarded with the rest of the session.
      await act(async () => {
        finish(
          json(
            action === 'revoke'
              ? { revoked: true }
              : { guestLinkToken: 'late-link' },
          ),
        );
        await Promise.resolve();
      });

      expect(screen.getByText(/Coordinator session ended/)).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { level: 3 }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('textbox', { name: 'Guest link' }),
      ).not.toBeInTheDocument();
      expect(
        api.requests.filter((request) => request.method === 'GET'),
      ).toHaveLength(1);
    },
  );

  it('shows the guest link state, the registrations and how many guests are missing', async () => {
    mockApi({ 'GET /public/coordinator/booking': () => json(booking) });
    renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const link = within(panel());
    expect(
      link.getByText('There is no active guest link.'),
    ).toBeInTheDocument();
    expect(
      link.getByRole('button', { name: 'Generate guest link' }),
    ).toBeInTheDocument();
    expect(
      link.queryByRole('button', { name: 'Revoke guest link' }),
    ).not.toBeInTheDocument();

    expect(within(slot('Guest 2')).getByText('Submitted')).toBeInTheDocument();
    expect(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Clear registration',
      }),
    ).toBeInTheDocument();
    // No placeholder row for the missing guest, only the count.
    expect(
      screen.queryByRole('heading', { level: 3, name: 'Guest 3' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('1 more guest still to register.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add a guest' }),
    ).toBeInTheDocument();
  });

  it('offers no new guest once all are registered', async () => {
    mockApi({
      'GET /public/coordinator/booking': () =>
        json({ ...booking, guestCount: 2 }),
    });
    renderApp(`/coordinator/${bookingId}`);

    expect(
      await screen.findByText('All guests are registered.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add a guest' }),
    ).not.toBeInTheDocument();
  });

  it('offers replace and revoke while the guest link is active', async () => {
    mockApi({ 'GET /public/coordinator/booking': () => json(linked) });
    renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const link = within(panel());
    expect(link.getByText('The guest link is active.')).toBeInTheDocument();
    expect(
      link.getByRole('button', { name: 'Create new guest link' }),
    ).toBeInTheDocument();
    expect(
      link.getByRole('button', { name: 'Revoke guest link' }),
    ).toBeInTheDocument();
    expect(
      link.queryByRole('button', { name: 'Generate guest link' }),
    ).not.toBeInTheDocument();
  });

  it('shows the names and authors of registered guests', async () => {
    mockApi({ 'GET /public/coordinator/booking': () => json(booking) });
    renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    expect(within(slot('Guest 2')).getByText('Jan Novak')).toBeInTheDocument();
    expect(
      within(slot('Guest 2')).getByText('Filled in by the guest'),
    ).toBeInTheDocument();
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
    coordinatorInvitations.capture();
    mockApi({
      'POST /public/sessions/coordinator': () =>
        nestError(404, 'Registration not found'),
    });
    renderApp('/coordinator');

    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();
    // A rejected link can't succeed later, so its token isn't kept around.
    expect(coordinatorInvitations.current()?.token ?? null).toBeNull();
  });

  it('issues the guest link, shows it once and refreshes the booking', async () => {
    let current = booking;
    const api = mockApi({
      'GET /public/coordinator/booking': () => json(current),
      [`POST ${guestLinkPath}`]: () => {
        current = linked;
        return json({ guestLinkToken: 'fresh-guest-token' });
      },
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );

    expect(
      await within(panel()).findByRole('textbox', { name: 'Guest link' }),
    ).toHaveValue(`${window.location.origin}/guest#token=fresh-guest-token`);
    await waitFor(() =>
      expect(
        within(panel()).getByText('The guest link is active.'),
      ).toBeInTheDocument(),
    );
    expect(
      api.requests.filter((request) => request.method === 'POST'),
    ).toHaveLength(1);
  });

  it('confirms before replacing an active guest link', async () => {
    const api = mockApi({
      'GET /public/coordinator/booking': () => json(linked),
      [`POST ${guestLinkPath}`]: () => json({ guestLinkToken: 'replacement' }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Create new guest link' }),
    );
    expect(
      api.requests.filter((request) => request.method === 'POST'),
    ).toHaveLength(0);
    await user.click(
      within(panel()).getByRole('button', { name: 'Yes, create' }),
    );

    expect(
      await within(panel()).findByRole('textbox', { name: 'Guest link' }),
    ).toHaveValue(`${window.location.origin}/guest#token=replacement`);
  });

  it('revokes the guest link after confirming', async () => {
    let current = linked;
    const api = mockApi({
      'GET /public/coordinator/booking': () => json(current),
      [`DELETE ${guestLinkPath}`]: () => {
        current = booking;
        return json({ revoked: true });
      },
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Revoke guest link' }),
    );
    await user.click(
      within(panel()).getByRole('button', { name: 'Yes, revoke' }),
    );

    expect(
      await within(panel()).findByText('Guest link revoked.'),
    ).toBeInTheDocument();
    expect(
      within(panel()).getByText('There is no active guest link.'),
    ).toBeInTheDocument();
    expect(
      api.requests.filter((request) => request.method === 'DELETE'),
    ).toHaveLength(1);
  });

  it('keeps the page when a revoke 404s but the booking is still readable', async () => {
    mockApi({
      'GET /public/coordinator/booking': () => json(linked),
      [`DELETE ${guestLinkPath}`]: () =>
        nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Revoke guest link' }),
    );
    await user.click(
      within(panel()).getByRole('button', { name: 'Yes, revoke' }),
    );

    expect(
      await within(panel()).findByText(
        /There is no active guest link to revoke/,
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
      [`POST ${guestLinkPath}`]: () => {
        accessValid = false;
        return nestError(404, 'Registration not found');
      },
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );

    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();
    expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
  });

  it('does not blame the link when a write 404s and the booking re-read fails for another reason', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return reads === 1
          ? json(booking)
          : nestError(429, 'ThrottlerException: Too Many Requests');
      },
      [`POST ${guestLinkPath}`]: () => nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );

    // Shown once, by the page banner, not again in the panel.
    expect(
      await screen.findByText('The latest progress could not be loaded.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Too many attempts/)).toHaveLength(1);
    expect(
      within(panel()).queryByText(/Too many attempts/),
    ).not.toBeInTheDocument();
    expect(
      within(panel()).queryByText(/could not be issued/),
    ).not.toBeInTheDocument();
    expect(reads).toBe(2);
  });

  it('keeps the link message when a generate 404s and the re-read confirms access', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return json(booking);
      },
      [`POST ${guestLinkPath}`]: () => nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );

    expect(
      await within(panel()).findByText(/The guest link could not be issued/),
    ).toBeInTheDocument();
    expect(reads).toBe(2);
    expect(
      screen.queryByText(/This coordinator link is unavailable/),
    ).not.toBeInTheDocument();
  });

  it('does not blame the link when a revoke 404s and the re-read is rate limited', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return reads === 1
          ? json(linked)
          : nestError(429, 'ThrottlerException: Too Many Requests');
      },
      [`DELETE ${guestLinkPath}`]: () =>
        nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Revoke guest link' }),
    );
    await user.click(
      within(panel()).getByRole('button', { name: 'Yes, revoke' }),
    );

    expect(
      await screen.findByText('The latest progress could not be loaded.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Too many attempts/)).toHaveLength(1);
    expect(
      within(panel()).queryByText(/There is no active guest link to revoke/),
    ).not.toBeInTheDocument();
    expect(reads).toBe(2);
  });

  it('keeps a 404ed write pending until the booking re-read settles', async () => {
    let reads = 0;
    let finishRead: () => void = () => undefined;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        if (reads === 1) return json(booking);
        return new Promise((resolve) => {
          finishRead = () => resolve(json(booking));
        });
      },
      [`POST ${guestLinkPath}`]: () => nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );

    await waitFor(() => expect(reads).toBe(2));
    expect(
      within(panel()).getByRole('button', { name: 'Generating…' }),
    ).toHaveAttribute('aria-busy', 'true');
    expect(
      within(panel()).queryByText(/could not be issued/),
    ).not.toBeInTheDocument();

    finishRead();

    expect(
      await within(panel()).findByText(/The guest link could not be issued/),
    ).toBeInTheDocument();
    expect(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    ).not.toHaveAttribute('aria-busy');
  });

  it('does not re-read the booking when a write fails for another reason', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return json(booking);
      },
      [`POST ${guestLinkPath}`]: () => nestError(500, 'Internal server error'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );

    expect(
      await within(panel()).findByText(/Something went wrong on our side/),
    ).toBeInTheDocument();
    expect(reads).toBe(1);
  });

  it('switches to the replace action before the booking re-read lands', async () => {
    let reads = 0;
    const api = mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        // The re-read after the write never lands, so only the patch shows.
        return reads === 1
          ? json(booking)
          : new Promise<MockResponse>(() => {});
      },
      [`POST ${guestLinkPath}`]: () =>
        json({ guestLinkToken: 'fresh-guest-token' }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );
    await within(panel()).findByRole('textbox', { name: 'Guest link' });
    await waitFor(() => expect(reads).toBe(2));

    const link = within(panel());
    expect(link.getByText('The guest link is active.')).toBeInTheDocument();
    expect(
      link.queryByRole('button', { name: 'Generate guest link' }),
    ).not.toBeInTheDocument();
    // Replacing now asks for confirmation instead of firing straight away.
    await user.click(
      link.getByRole('button', { name: 'Create new guest link' }),
    );
    expect(
      link.getByRole('button', { name: 'Yes, create' }),
    ).toBeInTheDocument();
    expect(
      api.requests.filter((request) => request.method === 'POST'),
    ).toHaveLength(1);
  });

  it('hides the revoke action before the booking re-read lands', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return reads === 1 ? json(linked) : new Promise<MockResponse>(() => {});
      },
      [`DELETE ${guestLinkPath}`]: () => json({ revoked: true }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Revoke guest link' }),
    );
    await user.click(
      within(panel()).getByRole('button', { name: 'Yes, revoke' }),
    );

    const link = within(panel());
    expect(
      await link.findByText('There is no active guest link.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(reads).toBe(2));
    expect(
      link.queryByRole('button', { name: 'Revoke guest link' }),
    ).not.toBeInTheDocument();
    expect(
      link.getByRole('button', { name: 'Generate guest link' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['generate', false],
    ['revoke', true],
  ] as const)(
    'refreshes progress on the guests after a successful %s',
    async (action, linkBefore) => {
      // Guest 2 submits while the page still shows nobody registered.
      let server: CoordinatorBooking = {
        ...booking,
        hasActiveGuestLink: linkBefore,
        submittedGuestCount: 0,
        guestRegistrations: [],
      };
      mockApi({
        'GET /public/coordinator/booking': () => json(server),
        [`${action === 'generate' ? 'POST' : 'DELETE'} ${guestLinkPath}`]:
          () => {
            server = { ...booking, hasActiveGuestLink: !linkBefore };
            return json(
              action === 'generate'
                ? { guestLinkToken: 'fresh-link' }
                : { revoked: true },
            );
          },
      });
      const { user } = renderApp(`/coordinator/${bookingId}`);
      await screen.findByText('2 more guests still to register.');

      const link = within(panel());
      if (action === 'generate') {
        await user.click(
          link.getByRole('button', { name: 'Generate guest link' }),
        );
      } else {
        await user.click(
          link.getByRole('button', { name: 'Revoke guest link' }),
        );
        await user.click(link.getByRole('button', { name: 'Yes, revoke' }));
      }

      expect(
        await screen.findByRole('heading', { level: 3, name: 'Guest 2' }),
      ).toBeInTheDocument();
      expect(
        link.getByText(
          linkBefore
            ? 'There is no active guest link.'
            : 'The guest link is active.',
        ),
      ).toBeInTheDocument();
    },
  );

  it('keeps the patched link state when an older booking refresh completes', async () => {
    let reads = 0;
    let finishRead!: (response: MockResponse) => void;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        if (reads === 1) return json(booking);
        if (reads === 2) {
          return new Promise<MockResponse>((resolve) => {
            finishRead = resolve;
          });
        }
        // The re-read after the write never lands, so only the patch shows.
        return new Promise<MockResponse>(() => {});
      },
      [`POST ${guestLinkPath}`]: () => json({ guestLinkToken: 'fresh-link' }),
    });
    const { user, queryClient } = renderApp(`/coordinator/${bookingId}`);
    await screen.findByRole('heading', { name: 'Guest 2' });
    const refresh = queryClient.refetchQueries({
      queryKey: ['coordinator', bookingId],
    });
    await waitFor(() => expect(reads).toBe(2));
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );
    await within(panel()).findByRole('textbox', { name: 'Guest link' });
    // No new read while the older one is in flight.
    expect(reads).toBe(2);

    await act(async () => {
      finishRead(json(booking));
      await refresh;
    });

    // The patch is applied once the older read has landed, not cancelled,
    // and the booking is then read again.
    expect(
      await within(panel()).findByText('The guest link is active.'),
    ).toBeInTheDocument();
    expect(
      within(panel()).getByRole('button', { name: 'Create new guest link' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(reads).toBe(3));
  });

  it('patches at once when the booking read in flight is paused offline', async () => {
    let finishWrite!: (response: MockResponse) => void;
    let server = booking;
    mockApi({
      'GET /public/coordinator/booking': () => json(server),
      [`POST ${guestLinkPath}`]: () =>
        new Promise<MockResponse>((resolve) => {
          finishWrite = resolve;
        }),
    });
    const { user, queryClient } = renderApp(`/coordinator/${bookingId}`);
    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const link = within(panel());
    await user.click(link.getByRole('button', { name: 'Generate guest link' }));

    try {
      // The write is already on its way; a read started now waits offline.
      onlineManager.setOnline(false);
      void queryClient.refetchQueries({ queryKey: ['coordinator', bookingId] });
      expect(
        queryClient.getQueryState(['coordinator', bookingId])?.fetchStatus,
      ).toBe('paused');

      server = linked;
      act(() => {
        finishWrite(json({ guestLinkToken: 'fresh-link' }));
      });

      expect(
        await link.findByRole('textbox', { name: 'Guest link' }),
      ).toBeInTheDocument();
      // Without waiting for the paused read, the panel offers a confirmed
      // replacement rather than a second plain generate.
      expect(
        await link.findByText('The guest link is active.'),
      ).toBeInTheDocument();
      expect(
        link.getByRole('button', { name: 'Create new guest link' }),
      ).toBeInTheDocument();
    } finally {
      onlineManager.setOnline(true);
    }
    // Back online, the read that runs includes the write.
    await waitFor(() =>
      expect(
        queryClient.getQueryState(['coordinator', bookingId])?.fetchStatus,
      ).toBe('idle'),
    );
    expect(link.getByText('The guest link is active.')).toBeInTheDocument();
  });

  it('stays unavailable when a slower write succeeds after access was lost', async () => {
    let reads = 0;
    let finishWrite!: (response: MockResponse) => void;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return reads === 1
          ? json(booking)
          : nestError(404, 'Registration not found');
      },
      [`POST ${guestLinkPath}`]: () =>
        new Promise<MockResponse>((resolve) => {
          finishWrite = resolve;
        }),
    });
    const { user, queryClient } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );
    await act(() =>
      queryClient.refetchQueries({ queryKey: ['coordinator', bookingId] }),
    );
    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();

    await act(async () => {
      finishWrite(json({ guestLinkToken: 'late-guest-token' }));
      await Promise.resolve();
    });
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));

    expect(
      screen.getByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();
    expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
  });

  it("does not cancel another write's re-read when a write succeeds meanwhile", async () => {
    let reads = 0;
    let finishRead!: (response: MockResponse) => void;
    let finishRelease!: (response: MockResponse) => void;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return reads === 1
          ? json(booking)
          : new Promise<MockResponse>((resolve) => {
              finishRead = resolve;
            });
      },
      [`POST ${guestLinkPath}`]: () => nestError(404, 'Registration not found'),
      [`DELETE ${releasePath(firstGuest)}`]: () =>
        new Promise<MockResponse>((resolve) => {
          finishRelease = resolve;
        }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Clear registration',
      }),
    );
    await user.click(
      within(slot('Guest 2')).getByRole('button', { name: 'Yes, clear' }),
    );
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );
    // The generate 404ed and is re-reading the booking.
    await waitFor(() => expect(reads).toBe(2));

    await act(async () => {
      finishRelease(json({ released: true }));
      await Promise.resolve();
    });
    await act(async () => {
      finishRead(nestError(404, 'Registration not found'));
      await Promise.resolve();
    });

    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();
    expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
    expect(reads).toBe(2);
  });

  it('refetches the booking after a write conflict, so the panel shows current state', async () => {
    let current = booking;
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return json(current);
      },
      [`POST ${guestLinkPath}`]: () => {
        // The host issued a link meanwhile.
        current = linked;
        return nestError(409, 'Booking was changed');
      },
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );

    expect(
      await within(panel()).findByText('The guest link is active.'),
    ).toBeInTheDocument();
    expect(reads).toBe(2);
    expect(within(panel()).getByRole('alert')).toHaveTextContent(
      'The booking changed at the same time. Try again in a moment.',
    );
    expect(within(panel()).queryByText(/Reload/)).not.toBeInTheDocument();
  });

  it('clears a registration after confirming, removing it before the re-read lands', async () => {
    let reads = 0;
    const api = mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        // The re-read after the write never lands, so only the patch shows.
        return reads === 1
          ? json(booking)
          : new Promise<MockResponse>(() => {});
      },
      [`DELETE ${releasePath(firstGuest)}`]: () => json({ released: true }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const row = within(slot('Guest 2'));
    await user.click(row.getByRole('button', { name: 'Clear registration' }));
    expect(
      api.requests.filter((request) => request.method === 'DELETE'),
    ).toHaveLength(0);
    await user.click(row.getByRole('button', { name: 'Yes, clear' }));

    expect(
      await screen.findByText('Registration cleared.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 3, name: 'Guest 2' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('2 more guests still to register.'),
    ).toBeInTheDocument();
    expect(screen.getByText('0 of 3 guests submitted')).toBeInTheDocument();
    await waitFor(() => expect(reads).toBe(2));
  });

  it('says the registration is already gone when a clear 404s and the booking is readable', async () => {
    mockApi({
      'GET /public/coordinator/booking': () => json(booking),
      [`DELETE ${releasePath(firstGuest)}`]: () =>
        nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const row = within(slot('Guest 2'));
    await user.click(row.getByRole('button', { name: 'Clear registration' }));
    await user.click(row.getByRole('button', { name: 'Yes, clear' }));

    expect(
      await row.findByText(/This registration is already gone/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/This coordinator link is unavailable/),
    ).not.toBeInTheDocument();
  });

  it('recovers on retry when the exchange returns no session body (deploy skew)', async () => {
    window.history.replaceState(null, '', '/coordinator#token=skew-link');
    coordinatorInvitations.capture();
    let exchanges = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith('/sessions/coordinator')) {
          expect(init?.headers).toMatchObject({
            Authorization: 'Bearer skew-link',
          });
          exchanges += 1;
          return Promise.resolve(
            exchanges === 1
              ? new Response(null, { status: 204 })
              : new Response(JSON.stringify({ bookingId })),
          );
        }
        return Promise.resolve(new Response(JSON.stringify(booking)));
      }),
    );
    const { user, router } = renderApp('/coordinator');

    expect(
      await screen.findByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/This coordinator link is unavailable/),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('River Loft')).toBeInTheDocument();
    expect(exchanges).toBe(2);
    expect(router.state.location.pathname).toBe(`/coordinator/${bookingId}`);
  });

  it('creates no booking query on the bare route', async () => {
    mockApi({});
    const { queryClient } = renderApp('/coordinator');

    await screen.findByText(/This coordinator link is unavailable/);
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .filter((query) => query.queryKey[0] === 'coordinator'),
    ).toHaveLength(0);
  });

  it('retries an exchange network failure from memory after the fragment is removed', async () => {
    window.history.replaceState(null, '', '/coordinator#token=retry-link');
    coordinatorInvitations.capture();
    let exchanges = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith('/sessions/coordinator')) {
          expect(init?.headers).toMatchObject({
            Authorization: 'Bearer retry-link',
          });
          exchanges += 1;
          return exchanges === 1
            ? Promise.reject(new Error('offline'))
            : Promise.resolve(new Response(JSON.stringify({ bookingId })));
        }
        return Promise.resolve(new Response(JSON.stringify(booking)));
      }),
    );
    const { user } = renderApp('/coordinator');

    await screen.findByText(/Could not reach Hostbot/);
    expect(window.location.hash).toBe('');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('River Loft')).toBeInTheDocument();
    expect(exchanges).toBe(2);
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

describe('Coordinator guest details', () => {
  const details = {
    surname: 'Novak',
    givenNames: 'Jan',
    dateOfBirth: '1990-05-12',
    citizenshipCode: 'CZE',
    documentNumber: 'AB123456',
    permanentHomeAddress: 'Prague',
  } as const;
  const registrationPath = (guestId: string) =>
    `/public/coordinator/guests/${guestId}/registration` as const;

  /** Answers Yes to permanent residence, so purpose and visa stay hidden. */
  function fill(element: HTMLElement) {
    const row = within(element);
    fireEvent.click(row.getByRole('radio', { name: 'Yes' }));
    const labels: Record<keyof typeof details, string> = {
      surname: 'Last Name',
      givenNames: 'First Name',
      dateOfBirth: 'Date of Birth',
      citizenshipCode: 'Citizenship',
      documentNumber: 'Passport or ID Number',
      permanentHomeAddress: 'Permanent Home Address',
    };
    for (const [name, label] of Object.entries(labels)) {
      fireEvent.change(row.getByLabelText(new RegExp(`^${label}`)), {
        target: { value: details[name as keyof typeof details] },
      });
    }
  }

  it('adds a guest without a precondition or replace flag, then closes the form', async () => {
    let added = false;
    const api = mockApi({
      'GET /public/coordinator/booking': () =>
        json(
          added
            ? {
                ...booking,
                submittedGuestCount: 2,
                guestRegistrations: [
                  ...booking.guestRegistrations,
                  {
                    id: secondGuest,
                    author: 'coordinator',
                    surname: details.surname,
                    givenNames: details.givenNames,
                    updatedAt: '2030-01-01T00:00:00.000Z',
                  },
                ],
              }
            : booking,
        ),
      'POST /public/coordinator/guests': () => {
        added = true;
        return json(
          {
            id: secondGuest,
            author: 'coordinator',
            details: { ...details, hasPermanentResidenceInCzechRepublic: true },
            submittedAt: '2030-01-01T00:00:00.000Z',
            updatedAt: '2030-01-01T00:00:00.000Z',
          },
          201,
        );
      },
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);
    await user.click(
      await screen.findByRole('button', { name: 'Add a guest' }),
    );
    const form = screen
      .getByRole('heading', { level: 3, name: 'New guest' })
      .closest('div') as HTMLElement;

    fill(form);
    await user.click(
      within(form).getByRole('button', { name: 'Save registration' }),
    );

    expect(await screen.findByText('Guest added.')).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 3, name: 'Guest 3' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add a guest' }),
    ).not.toBeInTheDocument();
    const post = api.requests.find((request) => request.method === 'POST');
    expect(post?.body).toEqual({
      ...details,
      hasPermanentResidenceInCzechRepublic: true,
    });
  });

  it('shows a full booking when the guest count was reached meanwhile', async () => {
    mockApi({
      'GET /public/coordinator/booking': () => json(booking),
      'POST /public/coordinator/guests': () =>
        json(
          {
            statusCode: 409,
            message: 'All guests of this booking are already registered.',
            code: 'BOOKING_FULL',
          },
          409,
        ),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);
    await user.click(
      await screen.findByRole('button', { name: 'Add a guest' }),
    );
    const form = screen
      .getByRole('heading', { level: 3, name: 'New guest' })
      .closest('div') as HTMLElement;

    fill(form);
    await user.click(
      within(form).getByRole('button', { name: 'Save registration' }),
    );

    expect(
      await within(form).findByText(
        /All guests of this booking are already registered/,
      ),
    ).toBeInTheDocument();
  });

  it('replaces guest-written details from an empty form, never reading them', async () => {
    // No GET of the registration is declared, so reading it would fail.
    const api = mockApi({
      'GET /public/coordinator/booking': () => json(booking),
      [`PUT ${registrationPath(firstGuest)}`]: () =>
        json({
          id: firstGuest,
          author: 'coordinator',
          details: { ...details, hasPermanentResidenceInCzechRepublic: true },
          submittedAt: '2030-01-01T09:00:00.000Z',
          updatedAt: '2030-01-01T11:00:00.000Z',
        }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);
    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const row = within(slot('Guest 2'));

    expect(row.getByText('Filled in by the guest')).toBeInTheDocument();
    expect(
      row.queryByRole('button', { name: 'View or edit details' }),
    ).not.toBeInTheDocument();

    await user.click(row.getByRole('button', { name: 'Enter new details' }));
    await user.click(
      row.getByRole('button', { name: 'Yes, enter new details' }),
    );

    expect(row.getByText(/Saving discards the details/)).toBeInTheDocument();
    expect(row.getByLabelText(/^Last Name/)).toHaveValue('');

    fill(
      row
        .getByRole('button', { name: 'Save registration' })
        .closest('li') as HTMLElement,
    );
    await user.click(row.getByRole('button', { name: 'Save registration' }));

    await row.findByText('Your registration has been saved.');
    expect(
      api.requests.find((request) => request.method === 'PUT')?.body,
    ).toMatchObject({
      replaceGuestDetails: true,
      expectedUpdatedAt: '2030-01-01T10:00:00.000Z',
    });
  });

  it('stays open on a later conflict after a replace save, reloading the latest details', async () => {
    const saved = {
      id: firstGuest,
      author: 'coordinator',
      details: { ...details, hasPermanentResidenceInCzechRepublic: true },
      submittedAt: '2030-01-01T09:00:00.000Z',
      updatedAt: '2030-01-01T10:30:00.000Z',
    } as const;
    // The host corrected the registration after the coordinator's save.
    const hostCorrected = {
      ...saved,
      details: { ...saved.details, surname: 'Novakova' },
      updatedAt: '2030-01-01T11:00:00.000Z',
    } as const;
    const puts: MockResponse[] = [
      json(saved),
      nestError(409, 'Registration was changed'),
      json({ ...hostCorrected, updatedAt: '2030-01-01T12:00:00.000Z' }),
    ];
    const api = mockApi({
      'GET /public/coordinator/booking': () => json(booking),
      [`PUT ${registrationPath(firstGuest)}`]: () => puts.shift()!,
      [`GET ${registrationPath(firstGuest)}`]: () => json(hostCorrected),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);
    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const row = within(slot('Guest 2'));

    await user.click(row.getByRole('button', { name: 'Enter new details' }));
    await user.click(
      row.getByRole('button', { name: 'Yes, enter new details' }),
    );
    const save = row.getByRole('button', { name: 'Save registration' });
    fill(save.closest('li') as HTMLElement);
    await user.click(save);
    await row.findByText('Your registration has been saved.');

    fireEvent.change(row.getByLabelText(/^First Name/), {
      target: { value: 'Jana' },
    });
    await user.click(row.getByRole('button', { name: 'Save registration' }));
    await user.click(
      await row.findByRole('button', {
        name: 'Refresh and review latest saved details',
      }),
    );

    const latest = await row.findByRole('region', {
      name: 'Latest saved details (your draft is preserved)',
    });
    expect(within(latest).getByText('Novakova')).toBeInTheDocument();
    expect(row.getByLabelText(/^First Name/)).toHaveValue('Jana');
    expect(
      row.queryByText(/These details can.t be shown/),
    ).not.toBeInTheDocument();

    await user.click(row.getByRole('button', { name: 'Save registration' }));
    await row.findByText('Your registration has been saved.');
    const bodies = api.requests
      .filter((request) => request.method === 'PUT')
      .map((request) => request.body);
    expect(bodies[0]).toMatchObject({ replaceGuestDetails: true });
    expect(bodies[1]).toMatchObject({
      expectedUpdatedAt: '2030-01-01T10:30:00.000Z',
    });
    expect(bodies[2]).toMatchObject({
      givenNames: 'Jana',
      expectedUpdatedAt: '2030-01-01T11:00:00.000Z',
    });
    // Once the details are the coordinator's, later saves correct them.
    for (const body of bodies.slice(1)) {
      expect(body).not.toHaveProperty('replaceGuestDetails');
    }
  });

  it('loads details the coordinator wrote for editing', async () => {
    const coordinatorWritten: CoordinatorBooking = {
      ...booking,
      guestRegistrations: [
        { ...booking.guestRegistrations[0], author: 'coordinator' },
      ],
    };
    mockApi({
      'GET /public/coordinator/booking': () => json(coordinatorWritten),
      [`GET ${registrationPath(firstGuest)}`]: () =>
        json({
          id: firstGuest,
          author: 'coordinator',
          details: { ...details, hasPermanentResidenceInCzechRepublic: true },
          submittedAt: '2030-01-01T10:00:00.000Z',
          updatedAt: '2030-01-01T10:00:00.000Z',
        }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);
    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const row = within(slot('Guest 2'));

    expect(row.getByText('Filled in by you')).toBeInTheDocument();
    await user.click(row.getByRole('button', { name: 'View or edit details' }));

    expect(await row.findByLabelText(/^Last Name/)).toHaveValue('Novak');
  });
});

describe('Coordinator lead guest', () => {
  const leadSlot = 'Guest 1 · Lead guest (you)';

  it('shows a submitted lead guest first on the overview, never offering to clear it', async () => {
    mockApi({ 'GET /public/coordinator/booking': () => json(booking) });
    renderApp(`/coordinator/${bookingId}`);
    await screen.findByRole('heading', { level: 3, name: leadSlot });
    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      leadSlot,
      'Guest 2',
    ]);
    const row = within(slot(leadSlot));
    expect(row.getByText('Jana Nováková')).toBeInTheDocument();
    expect(row.getByText('Filled in by the host')).toBeInTheDocument();
    expect(
      row.getByRole('button', { name: 'View or edit details' }),
    ).toBeInTheDocument();
    expect(
      row.queryByRole('button', { name: 'Clear registration' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Before your stay' }),
    ).not.toBeInTheDocument();
  });
});

describe('Coordinator wizard', () => {
  const leadPath = '/public/coordinator/lead-guest';
  const pendingLead = {
    id: booking.leadGuest.id,
    firstName: 'Jana',
    lastName: 'Nováková',
    status: 'pending',
  } as const;
  const leadDetails = {
    surname: 'Nováková',
    givenNames: 'Jana',
    dateOfBirth: '1990-05-12',
    citizenshipCode: 'CZE',
    documentNumber: 'LEAD-1',
    permanentHomeAddress: 'Prague',
    hasPermanentResidenceInCzechRepublic: true,
  } as const;
  const savedLead = {
    ...pendingLead,
    status: 'submitted',
    author: 'coordinator',
    details: leadDetails,
    updatedAt: '2030-01-01T00:00:00.000Z',
  } as const;

  /** A booking whose lead guest stays pending until the PUT saves it. */
  function mockPendingBooking(
    base: CoordinatorBooking,
    extra: Record<string, () => MockResponse> = {},
  ) {
    let saved = false;
    return mockApi({
      'GET /public/coordinator/booking': () =>
        json(
          saved
            ? {
                ...base,
                leadGuest: {
                  ...pendingLead,
                  status: 'submitted',
                  author: 'coordinator',
                  updatedAt: savedLead.updatedAt,
                },
              }
            : { ...base, leadGuest: pendingLead },
        ),
      [`GET ${leadPath}`]: () => json(saved ? savedLead : pendingLead),
      [`PUT ${leadPath}`]: () => {
        saved = true;
        return json(savedLead);
      },
      ...extra,
    });
  }

  async function fillInLeadGuest(user: ReturnType<typeof renderApp>['user']) {
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Your details' }),
    ).toHaveFocus();
    const continueButton = screen.getByRole('button', { name: 'Continue' });
    expect(continueButton).toBeDisabled();

    expect(await screen.findByLabelText(/^Last Name/)).toHaveValue('Nováková');
    expect(screen.getByLabelText(/^First Name/)).toHaveValue('Jana');
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    for (const [label, value] of [
      ['Date of Birth', leadDetails.dateOfBirth],
      ['Citizenship', leadDetails.citizenshipCode],
      ['Passport or ID Number', leadDetails.documentNumber],
      ['Permanent Home Address', leadDetails.permanentHomeAddress],
    ]) {
      fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), {
        target: { value },
      });
    }
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    expect(
      await screen.findByText('Your registration has been saved.'),
    ).toBeInTheDocument();
    // The lead guest's status follows from the booking re-read.
    await waitFor(() => expect(continueButton).toBeEnabled());
    await user.click(continueButton);
  }

  it('explains the registration, takes the lead guest, then registers some guests by hand before the link', async () => {
    const api = mockPendingBooking(booking, {
      [`POST ${guestLinkPath}`]: () =>
        json({ guestLinkToken: 'shared-guest-link' }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Before your stay',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/The law requires/)).toBeInTheDocument();
    expect(
      screen.getByText(/You are staying at River Loft, .*, as a group of 3\./),
    ).toBeInTheDocument();
    // The overview waits until the wizard is done.
    expect(
      screen.queryByRole('heading', { name: 'Guests' }),
    ).not.toBeInTheDocument();

    await fillInLeadGuest(user);
    const put = api.requests.find((request) => request.method === 'PUT');
    expect(put?.path).toBe(leadPath);
    expect(put?.body).toMatchObject({
      ...leadDetails,
      expectedUpdatedAt: null,
    });
    expect(put?.body).not.toHaveProperty('replaceGuestDetails');

    // Saving the lead guest flips its status, but the wizard carries on.
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'The rest of your group',
      }),
    ).toHaveFocus();
    expect(
      screen.getByText('1 more guest still needs to register.'),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Yes, register some myself' }),
    );
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Register guests yourself',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Guest 2' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add a guest' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      screen.getByRole('heading', { level: 2, name: 'Share the guest link' }),
    ).toBeInTheDocument();
    // Issued only on request, never by opening the step.
    expect(api.requests.some((request) => request.path === guestLinkPath)).toBe(
      false,
    );
    await user.click(
      within(panel()).getByRole('button', { name: 'Generate guest link' }),
    );
    expect(
      await within(panel()).findByDisplayValue(/shared-guest-link/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Guests' }),
    ).toBeInTheDocument();
    expect(
      within(slot('Guest 1 · Lead guest (you)')).getByText('Filled in by you'),
    ).toBeInTheDocument();
  });

  it('goes back from the link step to the choice', async () => {
    mockPendingBooking(booking);
    const { user } = renderApp(`/coordinator/${bookingId}`);
    await fillInLeadGuest(user);

    await user.click(
      await screen.findByRole('button', { name: 'No, just share the link' }),
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Share the guest link' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      screen.getByRole('heading', { level: 2, name: 'The rest of your group' }),
    ).toHaveFocus();
  });

  it('skips the group steps for a booking for one', async () => {
    mockPendingBooking({
      ...booking,
      guestCount: 1,
      submittedGuestCount: 0,
      guestRegistrations: [],
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);
    expect(await screen.findByText(/as one guest\./)).toBeInTheDocument();
    await fillInLeadGuest(user);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'All set' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/guest link/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Go to overview' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Guests' }),
    ).toBeInTheDocument();
  });

  it('skips the group steps when every other guest already registered', async () => {
    mockPendingBooking({ ...booking, guestCount: 2 });
    const { user } = renderApp(`/coordinator/${bookingId}`);
    await fillInLeadGuest(user);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'All set' }),
    ).toBeInTheDocument();
  });
});
