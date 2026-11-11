import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/api/query-keys';
import { HOST_SESSION_CHANNEL } from '@/lib/host-session-channel';
import { json, mockApi, nestError } from '@/test/mock-api';
import { renderApp, testHost } from '@/test/render-app';

const googleHref = (returnTo: string) =>
  `/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`;

describe('Sign in with Google', () => {
  it('links to Google from signin with the default return path', async () => {
    mockApi({});
    renderApp('/signin');

    expect(
      await screen.findByRole('link', { name: 'Continue with Google' }),
    ).toHaveAttribute('href', googleHref('/app/bookings'));
  });

  it('carries a safe returnTo through Google', async () => {
    mockApi({});
    renderApp('/signin?returnTo=/app/accommodations');

    expect(
      await screen.findByRole('link', { name: 'Continue with Google' }),
    ).toHaveAttribute('href', googleHref('/app/accommodations'));
  });

  it('ignores an unsafe returnTo', async () => {
    mockApi({});
    renderApp(`/signin?returnTo=${encodeURIComponent('//evil.com')}`);

    expect(
      await screen.findByRole('link', { name: 'Continue with Google' }),
    ).toHaveAttribute('href', googleHref('/app/bookings'));
  });

  it('links to Google from signup', async () => {
    mockApi({});
    renderApp('/signup');

    expect(
      await screen.findByRole('link', { name: 'Continue with Google' }),
    ).toHaveAttribute('href', googleHref('/app/bookings'));
  });

  it('shows a generic alert after a failed Google signin', async () => {
    mockApi({});
    renderApp('/signin?error=google');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Google sign-in didn't work. Try again or use your email and password.",
    );
  });

  it('shows no alert otherwise', async () => {
    mockApi({});
    renderApp('/signin');

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('finishes the handoff, announces it once and opens the returnTo page', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json([]),
    });
    const messages: unknown[] = [];
    const otherTab = new BroadcastChannel(HOST_SESSION_CHANNEL);
    otherTab.onmessage = (event: MessageEvent) => messages.push(event.data);

    const { queryClient, router } = renderApp(
      `/signin/google/complete?returnTo=${encodeURIComponent('/app/accommodations')}`,
    );

    await screen.findByRole('heading', { name: 'Accommodations' });
    expect(router.state.location.pathname).toBe('/app/accommodations');
    expect(queryClient.getQueryData(queryKeys.hostSession)).toEqual(testHost);

    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    otherTab.close();
    expect(messages).toHaveLength(1);
  });

  it('returns to signin with the Google error when there is no session', async () => {
    mockApi({ 'GET /auth/me': () => nestError(401, 'Unauthorized') });
    const { router } = renderApp('/signin/google/complete');

    await waitFor(() => expect(router.state.location.pathname).toBe('/signin'));
    expect(router.state.location.search).toBe('?error=google');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Google sign-in didn't work",
    );
  });
});
