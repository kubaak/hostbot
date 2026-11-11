import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/api/query-keys';
import type { Accommodation, Host } from '@/api/types';
import { HOST_SESSION_CHANNEL } from '@/lib/host-session-channel';
import {
  json,
  mockApi,
  nestError,
  type MockResponse,
  type MockRoutes,
} from '@/test/mock-api';
import { renderApp, testHost } from '@/test/render-app';

const hostA = testHost;
const hostB: Host = {
  ...testHost,
  id: '6877bc22d42d9bdc133e78b2',
  email: 'other@hostomat.test',
  displayName: 'Other Host',
};

const accommodationFor = (host: Host, name: string): Accommodation => ({
  id: `${host.id}-flat`,
  name,
  timeZone: 'Europe/Prague',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

/**
 * Simulates the shared cookie jar: whoever `signedIn` points to is who the
 * API sees, no matter which tab sends the request. `sessionCheckFails` makes
 * the session check fail as if the server were down.
 */
function mockSharedCookie(extraRoutes: MockRoutes = {}) {
  const cookie: { signedIn: Host | null; sessionCheckFails: boolean } = {
    signedIn: hostA,
    sessionCheckFails: false,
  };

  mockApi({
    ...extraRoutes,
    'GET /auth/me': () => {
      if (cookie.sessionCheckFails) return nestError(503, 'Unavailable');

      return cookie.signedIn
        ? json(cookie.signedIn)
        : nestError(401, 'Unauthorized');
    },
    'GET /accommodations': () =>
      json(
        cookie.signedIn === hostA
          ? [accommodationFor(hostA, 'Host A Loft')]
          : [accommodationFor(hostB, 'Host B Cabin')],
      ),
  });

  return cookie;
}

const cachedFor = (
  queryClient: ReturnType<typeof renderApp>['queryClient'],
  host: Host,
) => queryClient.getQueryCache().findAll({ queryKey: ['host', host.id] });

describe('host session changes in another tab', () => {
  it("drops the previous host's data when the session resolves to someone else", async () => {
    const cookie = mockSharedCookie();
    const { queryClient } = renderApp('/app/accommodations');

    await screen.findAllByText('Host A Loft');

    // Another tab signs in as host B; this tab rechecks, as on focus.
    cookie.signedIn = hostB;
    await act(() =>
      queryClient.invalidateQueries({ queryKey: queryKeys.hostSession }),
    );

    expect(await screen.findAllByText('Host B Cabin')).not.toHaveLength(0);
    expect(screen.queryAllByText('Host A Loft')).toEqual([]);
    expect(cachedFor(queryClient, hostA)).toEqual([]);
  });

  it("keeps the current host's data when the session rechecks as the same host", async () => {
    mockSharedCookie();
    const { queryClient } = renderApp('/app/accommodations');

    await screen.findAllByText('Host A Loft');
    const [cachedBefore] = cachedFor(queryClient, hostA);

    await act(() =>
      queryClient.invalidateQueries({ queryKey: queryKeys.hostSession }),
    );

    expect(cachedFor(queryClient, hostA)).toEqual([cachedBefore]);
    expect(screen.getAllByText('Host A Loft')).not.toHaveLength(0);
  });

  it('discards a draft typed as the previous host', async () => {
    const cookie = mockSharedCookie();
    const { user, queryClient } = renderApp('/app/accommodations/new');

    await user.type(await screen.findByLabelText('Name'), 'Draft by host A');

    cookie.signedIn = hostB;
    await act(() =>
      queryClient.invalidateQueries({ queryKey: queryKeys.hostSession }),
    );

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue(''));
  });

  it('rechecks the session when another tab announces a change', async () => {
    const cookie = mockSharedCookie();
    const { queryClient } = renderApp('/app/accommodations');

    await screen.findAllByText('Host A Loft');

    cookie.signedIn = null;
    const otherTab = new BroadcastChannel(HOST_SESSION_CHANNEL);
    otherTab.postMessage('changed');
    otherTab.close();

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(cachedFor(queryClient, hostA)).toEqual([]);
  });

  it('keeps the page and its draft when a background session check fails', async () => {
    const cookie = mockSharedCookie();
    const { user, queryClient } = renderApp('/app/accommodations/new');
    queryClient.setQueryDefaults(queryKeys.hostSession, { retry: false });

    await user.type(await screen.findByLabelText('Name'), 'Unsaved draft');

    cookie.sessionCheckFails = true;
    await act(() =>
      queryClient.invalidateQueries({ queryKey: queryKeys.hostSession }),
    );

    await waitFor(() =>
      expect(queryClient.getQueryState(queryKeys.hostSession)?.status).toBe(
        'error',
      ),
    );
    expect(screen.getByLabelText('Name')).toHaveValue('Unsaved draft');
  });

  it('ignores a late 401 from a request sent as the previous host', async () => {
    let answerCreate!: (response: MockResponse) => void;
    const cookie = mockSharedCookie({
      'POST /accommodations': () =>
        new Promise<MockResponse>((resolve) => {
          answerCreate = resolve;
        }),
    });
    const { user, queryClient, router } = renderApp('/app/accommodations/new');

    // Host A submits; the request is still in flight.
    await user.type(await screen.findByLabelText('Name'), 'River Loft');
    const timeZone = screen.getByLabelText('Time zone');
    await user.clear(timeZone);
    await user.type(timeZone, 'Europe/Prague');
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    // Meanwhile another tab signs in as host B, and this tab follows.
    cookie.signedIn = hostB;
    await act(() =>
      queryClient.invalidateQueries({ queryKey: queryKeys.hostSession }),
    );
    await waitFor(() =>
      expect(queryClient.getQueryData(queryKeys.hostSession)).toEqual(hostB),
    );

    // Host A's request finally fails as signed out.
    await act(async () => {
      answerCreate(nestError(401, 'Unauthorized'));
      await Promise.resolve();
    });

    expect(queryClient.getQueryData(queryKeys.hostSession)).toEqual(hostB);
    expect(router.state.location.pathname).toBe('/app/accommodations/new');
  });

  it('ends the session when a 401 turns out to mean signed out', async () => {
    const cookie = mockSharedCookie({
      // The cookie has expired by the time the request arrives.
      'POST /accommodations': () => {
        cookie.signedIn = null;
        return nestError(401, 'Unauthorized');
      },
    });
    const { user, router } = renderApp('/app/accommodations/new');

    await user.type(await screen.findByLabelText('Name'), 'River Loft');
    const timeZone = screen.getByLabelText('Time zone');
    await user.clear(timeZone);
    await user.type(timeZone, 'Europe/Prague');
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.search).toBe(
      `?returnTo=${encodeURIComponent('/app/accommodations/new')}`,
    );
  });

  it('keeps a renewed login when a 401 from before it arrives late', async () => {
    let answerCreate!: (response: MockResponse) => void;
    const cookie = mockSharedCookie({
      'POST /accommodations': () =>
        new Promise<MockResponse>((resolve) => {
          answerCreate = resolve;
        }),
    });
    const { user, queryClient, router } = renderApp('/app/accommodations/new');

    // Host A submits; the request is still in flight.
    await user.type(await screen.findByLabelText('Name'), 'River Loft');
    const timeZone = screen.getByLabelText('Time zone');
    await user.clear(timeZone);
    await user.type(timeZone, 'Europe/Prague');
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    // The cookie it carried expires, then host A signs in again elsewhere.
    cookie.signedIn = null;
    cookie.signedIn = hostA;
    const checkedBefore =
      queryClient.getQueryState(queryKeys.hostSession)?.dataUpdatedAt ?? 0;

    // The old request finally fails as signed out.
    await act(async () => {
      answerCreate(nestError(401, 'Unauthorized'));
      await Promise.resolve();
    });

    // The 401 triggers a session check, which finds host A signed in.
    await waitFor(() =>
      expect(
        queryClient.getQueryState(queryKeys.hostSession)?.dataUpdatedAt,
      ).toBeGreaterThan(checkedBefore),
    );
    expect(queryClient.getQueryData(queryKeys.hostSession)).toEqual(hostA);
    expect(router.state.location.pathname).toBe('/app/accommodations/new');
  });
});
