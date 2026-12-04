import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, nestError } from '@/test/mock-api';
import { renderApp, testHost } from '@/test/render-app';

const signedOut = () => nestError(401, 'Unauthorized');

describe('host authentication', () => {
  it('sends a signed-out visitor to signin and back to the page they wanted', async () => {
    const { requests } = mockApi({
      'GET /auth/me': signedOut,
      'POST /auth/signin': () => json({ host: testHost }),
      'GET /accommodations': () => json([]),
    });
    const { user, router } = renderApp('/app/accommodations');

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.search).toBe(
      `?returnTo=${encodeURIComponent('/app/accommodations')}`,
    );

    await user.type(screen.getByLabelText('Email'), ' host@hostomat.test ');
    await user.type(screen.getByLabelText('Password'), 'SecurePassword123!');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await screen.findByRole('heading', { name: 'Accommodations' });
    expect(requests).toContainEqual({
      method: 'POST',
      path: '/auth/signin',
      body: { email: 'host@hostomat.test', password: 'SecurePassword123!' },
    });
  });

  it('validates the form before sending anything', async () => {
    const { requests } = mockApi({});
    const { user } = renderApp('/signin');

    await user.click(await screen.findByRole('button', { name: 'Sign in' }));

    expect(screen.getAllByText('This field is required.')).toHaveLength(2);
    expect(screen.getByLabelText('Email')).toHaveFocus();
    expect(requests).toEqual([]);
  });

  it('reports wrong credentials without leaving the page', async () => {
    mockApi({
      'POST /auth/signin': () => nestError(401, 'Invalid email or password'),
    });
    const { user, router } = renderApp('/signin');

    await user.type(
      await screen.findByLabelText('Email'),
      'host@hostomat.test',
    );
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The email or password is incorrect.',
    );
    expect(router.state.location.pathname).toBe('/signin');
    expect(screen.getByLabelText('Email')).toHaveValue('host@hostomat.test');
  });

  it('shows a wait message when signin is rate limited', async () => {
    mockApi({
      'POST /auth/signin': () => nestError(429, 'ThrottlerException'),
    });
    const { user } = renderApp('/signin');

    await user.type(
      await screen.findByLabelText('Email'),
      'host@hostomat.test',
    );
    await user.type(screen.getByLabelText('Password'), 'SecurePassword123!');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts. Wait a minute, then try again.',
    );
  });

  it('returns to signin when the host session expires mid-use', async () => {
    // The cookie expires after the session check, before the bookings call.
    let expired = false;
    mockApi({
      'GET /auth/me': () => (expired ? signedOut() : json(testHost)),
      'GET /bookings': () => {
        expired = true;
        return signedOut();
      },
    });
    const { router, queryClient } = renderApp('/app/bookings');

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.search).toBe(
      `?returnTo=${encodeURIComponent('/app/bookings')}`,
    );
    expect(queryClient.getQueryCache().findAll({ queryKey: ['host'] })).toEqual(
      [],
    );
  });

  it.each([false, true])(
    'signs out to a plain signin page and drops private data (StrictMode: %s)',
    async (strict) => {
      mockApi({
        'GET /auth/me': () => json(testHost),
        'GET /bookings': () => json([]),
        'POST /auth/signout': () => ({ status: 204 }),
      });
      const { user, router, queryClient } = renderApp('/app/bookings', {
        strict,
      });

      await screen.findByText('No bookings yet');
      await user.click(screen.getByRole('button', { name: 'Sign out' }));

      await screen.findByRole('heading', { name: 'Sign in' });
      expect(router.state.location.search).toBe('');
      expect(queryClient.getQueryData(['host-session'])).toBeNull();
      expect(
        queryClient.getQueryCache().findAll({ queryKey: ['host'] }),
      ).toEqual([]);
    },
  );
});

describe('host signup', () => {
  async function fillSignUpForm(user: ReturnType<typeof renderApp>['user']) {
    await user.type(await screen.findByLabelText('Email'), 'new@hostomat.test');
    await user.type(screen.getByLabelText(/Display name/), 'New Host');
    await user.type(screen.getByLabelText('Password'), 'SecurePassword123!');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
  }

  it('creates the account, signs in, and opens bookings', async () => {
    const { requests } = mockApi({
      'POST /auth/signup': () => json(testHost, 201),
      'POST /auth/signin': () => json({ host: testHost }),
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp('/signup');

    await fillSignUpForm(user);

    await screen.findByRole('heading', { name: 'Bookings' });
    expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'POST /auth/signup',
      'POST /auth/signin',
      'GET /bookings',
    ]);
  });

  it('sends the host to signin if the follow-up signin fails', async () => {
    mockApi({
      'POST /auth/signup': () => json(testHost, 201),
      'POST /auth/signin': () => nestError(429, 'ThrottlerException'),
    });
    const { user } = renderApp('/signup');

    await fillSignUpForm(user);

    expect(
      await screen.findByText('Your account was created. Sign in to continue.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('new@hostomat.test');
  });

  it('explains when the email is already registered', async () => {
    mockApi({
      'POST /auth/signup': () => nestError(409, 'Email already registered'),
    });
    const { user } = renderApp('/signup');

    await fillSignUpForm(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email already exists.',
    );
  });
});
