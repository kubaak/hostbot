import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Accommodation } from '@/api/types';
import { json, mockApi, nestError } from '@/test/mock-api';
import { renderApp, testHost } from '@/test/render-app';

const accommodation: Accommodation = {
  id: '507f1f77bcf86cd799439011',
  name: 'River Loft',
  address: 'Main Street 10, Prague',
  timeZone: 'Europe/Prague',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

async function fillRequiredFields(user: ReturnType<typeof renderApp>['user']) {
  await user.type(await screen.findByLabelText('Name'), '  River Loft  ');
  const timeZone = screen.getByLabelText('Time zone');
  await user.clear(timeZone);
  await user.type(timeZone, 'Europe/Prague');
}

describe('accommodations', () => {
  it('shows an empty state with a way to add the first accommodation', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json([]),
    });
    renderApp('/app/accommodations');

    const emptyState = (await screen.findByText('No accommodations yet'))
      .parentElement!;
    expect(
      within(emptyState).getByRole('link', { name: 'Add accommodation' }),
    ).toHaveAttribute('href', '/app/accommodations/new');
  });

  it('creates an accommodation with trimmed values and confirms it', async () => {
    let saved: Accommodation[] = [];
    const { requests } = mockApi({
      'GET /auth/me': () => json(testHost),
      'POST /accommodations': () => {
        saved = [accommodation];
        return json(accommodation, 201);
      },
      'GET /accommodations': () => json(saved),
    });
    const { user, router } = renderApp('/app/accommodations/new');

    await fillRequiredFields(user);
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    expect(
      await screen.findByText('River Loft was added.'),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/app/accommodations');
    expect(requests).toContainEqual({
      method: 'POST',
      path: '/accommodations',
      body: { name: 'River Loft', timeZone: 'Europe/Prague' },
    });
  });

  it('requires every UbyPort field once the section is turned on', async () => {
    const { requests } = mockApi({ 'GET /auth/me': () => json(testHost) });
    const { user } = renderApp('/app/accommodations/new');

    await fillRequiredFields(user);
    await user.click(screen.getByLabelText(/Configure UbyPort reporting/));
    await user.type(
      screen.getByLabelText('UbyPort reporting email'),
      'not-an-email',
    );
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    expect(screen.getAllByText('This field is required.')).toHaveLength(2);
    expect(
      screen.getByText('Enter a valid email address.'),
    ).toBeInTheDocument();
    expect(requests.filter(({ method }) => method === 'POST')).toEqual([]);
  });

  it('rejects a time zone that is not in the list', async () => {
    const { requests } = mockApi({ 'GET /auth/me': () => json(testHost) });
    const { user } = renderApp('/app/accommodations/new');

    await user.type(await screen.findByLabelText('Name'), 'River Loft');
    const timeZone = screen.getByLabelText('Time zone');
    await user.clear(timeZone);
    await user.type(timeZone, 'Prague');
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    expect(
      screen.getByText(
        'Choose a time zone from the list, such as Europe/Prague.',
      ),
    ).toBeInTheDocument();
    expect(requests.filter(({ method }) => method === 'POST')).toEqual([]);
  });

  it('keeps the input and shows server validation messages on rejection', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      'POST /accommodations': () =>
        nestError(400, [
          'name must be shorter than or equal to 200 characters',
        ]),
    });
    const { user } = renderApp('/app/accommodations/new');

    await fillRequiredFields(user);
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Some of the information needs fixing.');
    expect(alert).toHaveTextContent(
      'name must be shorter than or equal to 200 characters',
    );
    expect(screen.getByLabelText('Name')).toHaveValue('  River Loft  ');
  });

  it('ignores UbyPort values once the section is turned off', async () => {
    const { requests } = mockApi({
      'GET /auth/me': () => json(testHost),
      'POST /accommodations': () => json(accommodation, 201),
      'GET /accommodations': () => json([accommodation]),
    });
    const { user } = renderApp('/app/accommodations/new');

    await fillRequiredFields(user);
    const toggle = screen.getByLabelText(/Configure UbyPort reporting/);
    await user.click(toggle);
    // Too long to be valid: it must not block submission once hidden.
    await user.click(screen.getByLabelText('UbyPort accommodation ID'));
    await user.paste('x'.repeat(101));
    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    expect(
      await screen.findByText('River Loft was added.'),
    ).toBeInTheDocument();
    expect(requests).toContainEqual({
      method: 'POST',
      path: '/accommodations',
      body: { name: 'River Loft', timeZone: 'Europe/Prague' },
    });
  });

  it('applies UbyPort length limits while the section is on', async () => {
    const { requests } = mockApi({ 'GET /auth/me': () => json(testHost) });
    const { user } = renderApp('/app/accommodations/new');

    await fillRequiredFields(user);
    await user.click(screen.getByLabelText(/Configure UbyPort reporting/));
    await user.click(screen.getByLabelText('UbyPort accommodation ID'));
    await user.paste('x'.repeat(101));
    await user.type(screen.getByLabelText('UbyPort accommodation code'), 'ABC');
    await user.type(
      screen.getByLabelText('UbyPort reporting email'),
      'reports@example.com',
    );
    await user.click(screen.getByRole('button', { name: 'Add accommodation' }));

    expect(screen.getByText('Use at most 100 characters.')).toBeInTheDocument();
    expect(requests.filter(({ method }) => method === 'POST')).toEqual([]);
  });
});
