import { StrictMode } from 'react';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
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
  coordinatorInvitations.clear();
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
    expect(screen.getByText('1 of 2 guests submitted')).toBeInTheDocument();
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
        'GET /public/coordinator/booking': () => json(booking),
        [`${action === 'revoke' ? 'DELETE' : 'POST'} ${slotPath(action === 'generate' ? secondGuest : firstGuest, action === 'revoke' ? 'access' : 'token')}`]:
          () =>
            new Promise<MockResponse>((resolve) => {
              finish = resolve;
            }),
        'DELETE /public/sessions/coordinator': () => ({ status: 204 }),
      });
      const { user } = renderApp(`/coordinator/${bookingId}`);
      await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
      const row = within(slot(action === 'generate' ? 'Guest 2' : 'Guest 1'));
      const label =
        action === 'generate'
          ? 'Generate guest link'
          : action === 'replace'
            ? 'Create replacement link'
            : 'Revoke guest link';
      await user.click(row.getByRole('button', { name: label }));
      if (action !== 'generate') {
        await user.click(
          row.getByRole('button', {
            name: action === 'replace' ? 'Yes, replace' : 'Yes, revoke',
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
              : { guestToken: 'late-link' },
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

  it('does not blame the slot when a write 404s and the booking re-read fails for another reason', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return reads === 1
          ? json(booking)
          : nestError(429, 'ThrottlerException: Too Many Requests');
      },
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );

    // Shown once, by the page banner, not again in the row.
    expect(
      await screen.findByText('The latest progress could not be loaded.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Too many attempts/)).toHaveLength(1);
    expect(
      within(slot('Guest 2')).queryByText(/Too many attempts/),
    ).not.toBeInTheDocument();
    expect(
      within(slot('Guest 2')).queryByText(/A link could not be issued/),
    ).not.toBeInTheDocument();
    expect(reads).toBe(2);
  });

  it('keeps the slot message when a generate 404s and the re-read confirms access', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return json(booking);
      },
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );

    expect(
      await within(slot('Guest 2')).findByText(/A link could not be issued/),
    ).toBeInTheDocument();
    expect(reads).toBe(2);
    expect(
      screen.queryByText(/This coordinator link is unavailable/),
    ).not.toBeInTheDocument();
  });

  it('does not blame the slot when a revoke 404s and the re-read is rate limited', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return reads === 1
          ? json(booking)
          : nestError(429, 'ThrottlerException: Too Many Requests');
      },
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
      await screen.findByText('The latest progress could not be loaded.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Too many attempts/)).toHaveLength(1);
    expect(
      within(slot('Guest 1')).queryByText(
        /This guest has no active link to revoke/,
      ),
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
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        nestError(404, 'Registration not found'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );

    await waitFor(() => expect(reads).toBe(2));
    expect(
      within(slot('Guest 2')).getByRole('button', { name: 'Generating…' }),
    ).toHaveAttribute('aria-busy', 'true');
    expect(
      within(slot('Guest 2')).queryByText(/A link could not be issued/),
    ).not.toBeInTheDocument();

    finishRead();

    expect(
      await within(slot('Guest 2')).findByText(/A link could not be issued/),
    ).toBeInTheDocument();
    expect(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    ).not.toHaveAttribute('aria-busy');
  });

  it('does not re-read the booking when a write fails for another reason', async () => {
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return json(booking);
      },
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        nestError(500, 'Internal server error'),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );

    expect(
      await within(slot('Guest 2')).findByText(
        /Something went wrong on our side/,
      ),
    ).toBeInTheDocument();
    expect(reads).toBe(1);
  });

  it('switches the row to the replace action before the booking re-read lands', async () => {
    let reads = 0;
    const api = mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        // The re-read after the write never lands, so only the patch shows.
        return reads === 1
          ? json(booking)
          : new Promise<MockResponse>(() => {});
      },
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        json({ guestToken: 'fresh-guest-token' }),
    });
    const { user } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );
    await within(slot('Guest 2')).findByRole('textbox', { name: 'Guest link' });
    await waitFor(() => expect(reads).toBe(2));

    const row = within(slot('Guest 2'));
    expect(row.getByText('Link active')).toBeInTheDocument();
    expect(
      row.queryByRole('button', { name: 'Generate guest link' }),
    ).not.toBeInTheDocument();
    // Replacing now asks for confirmation instead of firing straight away.
    await user.click(
      row.getByRole('button', { name: 'Create replacement link' }),
    );
    expect(
      row.getByRole('button', { name: 'Yes, replace' }),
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
        return reads === 1
          ? json(booking)
          : new Promise<MockResponse>(() => {});
      },
      [`DELETE ${slotPath(firstGuest, 'access')}`]: () =>
        json({ revoked: true }),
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

    const row = within(slot('Guest 1'));
    expect(await row.findByText('No active link')).toBeInTheDocument();
    await waitFor(() => expect(reads).toBe(2));
    expect(
      row.queryByRole('button', { name: 'Revoke guest link' }),
    ).not.toBeInTheDocument();
    expect(
      row.getByRole('button', { name: 'Generate guest link' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['generate', false],
    ['revoke', true],
  ] as const)(
    'refreshes progress on other slots after a successful %s',
    async (action, linkBefore) => {
      // Guest 1 submits while the page still shows them as pending.
      let server: CoordinatorBooking = {
        ...booking,
        submittedGuestCount: 0,
        guestRegistrations: [
          { id: firstGuest, status: 'pending', hasActiveLink: true },
          { id: secondGuest, status: 'pending', hasActiveLink: linkBefore },
        ],
      };
      const write =
        action === 'generate'
          ? `POST ${slotPath(secondGuest, 'token')}`
          : `DELETE ${slotPath(secondGuest, 'access')}`;
      mockApi({
        'GET /public/coordinator/booking': () => json(server),
        [write]: () => {
          server = {
            ...booking,
            guestRegistrations: [
              booking.guestRegistrations[0],
              {
                id: secondGuest,
                status: 'pending',
                hasActiveLink: !linkBefore,
              },
            ],
          };
          return json(
            action === 'generate'
              ? { guestToken: 'fresh-link' }
              : { revoked: true },
          );
        },
      });
      const { user } = renderApp(`/coordinator/${bookingId}`);
      await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
      expect(within(slot('Guest 1')).getByText('Pending')).toBeInTheDocument();

      const row = within(slot('Guest 2'));
      if (action === 'generate') {
        await user.click(
          row.getByRole('button', { name: 'Generate guest link' }),
        );
      } else {
        await user.click(
          row.getByRole('button', { name: 'Revoke guest link' }),
        );
        await user.click(row.getByRole('button', { name: 'Yes, revoke' }));
      }

      expect(
        await within(slot('Guest 1')).findByText('Submitted'),
      ).toBeInTheDocument();
      expect(
        row.getByText(linkBefore ? 'No active link' : 'Link active'),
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
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        json({ guestToken: 'fresh-link' }),
    });
    const { user, queryClient } = renderApp(`/coordinator/${bookingId}`);
    await screen.findByRole('heading', { name: 'Guest 2' });
    const refresh = queryClient.refetchQueries({
      queryKey: ['coordinator', bookingId],
    });
    await waitFor(() => expect(reads).toBe(2));
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );
    await within(slot('Guest 2')).findByRole('textbox', { name: 'Guest link' });
    // No new read while the older one is in flight.
    expect(reads).toBe(2);

    await act(async () => {
      finishRead(json(booking));
      await refresh;
    });

    // The patch is applied once the older read has landed, not cancelled,
    // and the booking is then read again.
    expect(
      await within(slot('Guest 2')).findByText('Link active'),
    ).toBeInTheDocument();
    expect(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Create replacement link',
      }),
    ).toBeInTheDocument();
    await waitFor(() => expect(reads).toBe(3));
  });

  it('patches at once when the booking read in flight is paused offline', async () => {
    let finishWrite!: (response: MockResponse) => void;
    let server = booking;
    mockApi({
      'GET /public/coordinator/booking': () => json(server),
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        new Promise<MockResponse>((resolve) => {
          finishWrite = resolve;
        }),
    });
    const { user, queryClient } = renderApp(`/coordinator/${bookingId}`);
    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    const row = within(slot('Guest 2'));
    await user.click(row.getByRole('button', { name: 'Generate guest link' }));

    try {
      // The write is already on its way; a read started now waits offline.
      onlineManager.setOnline(false);
      void queryClient.refetchQueries({ queryKey: ['coordinator', bookingId] });
      expect(
        queryClient.getQueryState(['coordinator', bookingId])?.fetchStatus,
      ).toBe('paused');

      server = {
        ...booking,
        guestRegistrations: [
          booking.guestRegistrations[0],
          { id: secondGuest, status: 'pending', hasActiveLink: true },
        ],
      };
      act(() => {
        finishWrite(json({ guestToken: 'fresh-link' }));
      });

      expect(
        await row.findByRole('textbox', { name: 'Guest link' }),
      ).toBeInTheDocument();
      // Without waiting for the paused read, the row offers a confirmed
      // replacement rather than a second plain generate.
      expect(await row.findByText('Link active')).toBeInTheDocument();
      expect(
        row.getByRole('button', { name: 'Create replacement link' }),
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
    expect(row.getByText('Link active')).toBeInTheDocument();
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
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        new Promise<MockResponse>((resolve) => {
          finishWrite = resolve;
        }),
    });
    const { user, queryClient } = renderApp(`/coordinator/${bookingId}`);

    await screen.findByRole('heading', { level: 3, name: 'Guest 2' });
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );
    await act(() =>
      queryClient.refetchQueries({ queryKey: ['coordinator', bookingId] }),
    );
    expect(
      await screen.findByText(/This coordinator link is unavailable/),
    ).toBeInTheDocument();

    await act(async () => {
      finishWrite(json({ guestToken: 'late-guest-token' }));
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
    let finishRevoke!: (response: MockResponse) => void;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return reads === 1
          ? json(booking)
          : new Promise<MockResponse>((resolve) => {
              finishRead = resolve;
            });
      },
      [`POST ${slotPath(secondGuest, 'token')}`]: () =>
        nestError(404, 'Registration not found'),
      [`DELETE ${slotPath(firstGuest, 'access')}`]: () =>
        new Promise<MockResponse>((resolve) => {
          finishRevoke = resolve;
        }),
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
    await user.click(
      within(slot('Guest 2')).getByRole('button', {
        name: 'Generate guest link',
      }),
    );
    // The generate 404ed and is re-reading the booking.
    await waitFor(() => expect(reads).toBe(2));

    await act(async () => {
      finishRevoke(json({ revoked: true }));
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

  it('refetches the booking after a write conflict, so the row shows current state', async () => {
    let current = booking;
    let reads = 0;
    mockApi({
      'GET /public/coordinator/booking': () => {
        reads += 1;
        return json(current);
      },
      [`POST ${slotPath(secondGuest, 'token')}`]: () => {
        // Someone else issued a link meanwhile.
        current = {
          ...booking,
          guestRegistrations: booking.guestRegistrations.map((value) =>
            value.id === secondGuest
              ? { ...value, hasActiveLink: true }
              : value,
          ),
        };
        return nestError(409, 'Booking was changed');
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
      await within(slot('Guest 2')).findByText('Link active'),
    ).toBeInTheDocument();
    expect(reads).toBe(2);
    expect(within(slot('Guest 2')).getByRole('alert')).toHaveTextContent(
      'The booking changed at the same time. Try again in a moment.',
    );
    expect(
      within(slot('Guest 2')).queryByText(/Reload/),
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

    await screen.findByText(/Could not reach Hostomat/);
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
