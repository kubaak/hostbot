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

  describe('detail', () => {
    const path = `/app/accommodations/${accommodation.id}`;
    const apiPath = `/accommodations/${accommodation.id}` as const;

    it('opens from the list', async () => {
      mockApi({
        'GET /auth/me': () => json(testHost),
        'GET /accommodations': () => json([accommodation]),
        [`GET ${apiPath}`]: () => json(accommodation),
      });
      const { user, router } = renderApp('/app/accommodations');

      const table = await screen.findByRole('table');
      await user.click(within(table).getByRole('link', { name: 'River Loft' }));

      expect(await screen.findByLabelText('Name')).toHaveValue('River Loft');
      expect(router.state.location.pathname).toBe(path);
    });

    it('sends only the changed fields, trimmed', async () => {
      const updated = { ...accommodation, name: 'River Loft II' };
      const { requests } = mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () => json(accommodation),
        [`PATCH ${apiPath}`]: () => json(updated),
        'GET /accommodations': () => json([updated]),
      });
      const { user } = renderApp(path);

      const save = await screen.findByRole('button', { name: 'Save changes' });
      expect(save).toBeDisabled();

      const name = screen.getByLabelText('Name');
      await user.clear(name);
      await user.type(name, ' River Loft II ');
      await user.click(save);

      expect(
        await screen.findByText('Accommodation updated.'),
      ).toBeInTheDocument();
      expect(requests).toContainEqual({
        method: 'PATCH',
        path: apiPath,
        body: { name: 'River Loft II' },
      });
      expect(screen.getByLabelText('Name')).toHaveValue('River Loft II');
    });

    it('saves other changes when the stored time zone is not in this browser', async () => {
      // The API accepts any string, and engines name some zones differently.
      const legacy = { ...accommodation, timeZone: 'Legacy/Zone' };
      const { requests } = mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () => json(legacy),
        [`PATCH ${apiPath}`]: () => json({ ...legacy, name: 'River Loft!' }),
        'GET /accommodations': () => json([legacy]),
      });
      const { user } = renderApp(path);

      await user.type(await screen.findByLabelText('Name'), '!');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));

      expect(
        await screen.findByText('Accommodation updated.'),
      ).toBeInTheDocument();
      expect(requests).toContainEqual({
        method: 'PATCH',
        path: apiPath,
        body: { name: 'River Loft!' },
      });
    });

    it('still rejects a changed time zone that is not in the list', async () => {
      const legacy = { ...accommodation, timeZone: 'Legacy/Zone' };
      const { requests } = mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () => json(legacy),
      });
      const { user } = renderApp(path);

      const timeZone = await screen.findByLabelText('Time zone');
      await user.clear(timeZone);
      await user.type(timeZone, 'Other/Zone');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));

      expect(
        await screen.findByText(
          'Choose a time zone from the list, such as Europe/Prague.',
        ),
      ).toBeInTheDocument();
      expect(requests.filter(({ method }) => method === 'PATCH')).toEqual([]);
    });

    it('explains that an address cannot be cleared', async () => {
      const { requests } = mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () => json(accommodation),
      });
      const { user } = renderApp(path);

      await user.clear(await screen.findByLabelText(/Address/));

      expect(
        screen.getByText(
          'Clearing the address is not supported yet. Enter a new address instead.',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toBeDisabled();
      expect(requests.filter(({ method }) => method === 'PATCH')).toEqual([]);
    });

    it('keeps saved UbyPort details editable but not removable', async () => {
      const ubyportConfig = {
        accommodationId: '12345',
        accommodationCode: 'ABC123',
        email: 'reports@example.com',
      };
      const changedConfig = { ...ubyportConfig, accommodationCode: 'XYZ' };
      const withUbyport = { ...accommodation, ubyportConfig };
      const { requests } = mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () => json(withUbyport),
        [`PATCH ${apiPath}`]: () =>
          json({ ...withUbyport, ubyportConfig: changedConfig }),
        'GET /accommodations': () => json([withUbyport]),
      });
      const { user } = renderApp(path);

      const code = await screen.findByLabelText('UbyPort accommodation code');
      expect(
        screen.queryByLabelText(/Configure UbyPort reporting/),
      ).not.toBeInTheDocument();

      await user.clear(code);
      await user.type(code, 'XYZ');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));

      expect(
        await screen.findByText('Accommodation updated.'),
      ).toBeInTheDocument();
      expect(requests).toContainEqual({
        method: 'PATCH',
        path: apiPath,
        body: { ubyportConfig: changedConfig },
      });
    });

    it('shows server validation messages and keeps the draft', async () => {
      mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () => json(accommodation),
        [`PATCH ${apiPath}`]: () =>
          nestError(400, ['timeZone must be a valid IANA time zone']),
      });
      const { user } = renderApp(path);

      const timeZone = await screen.findByLabelText('Time zone');
      await user.clear(timeZone);
      await user.type(timeZone, 'Europe/Berlin');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(
        'timeZone must be a valid IANA time zone',
      );
      expect(screen.getByLabelText('Time zone')).toHaveValue('Europe/Berlin');
    });

    it('deletes after confirmation and returns to the list', async () => {
      let saved = [accommodation];
      const { requests } = mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () => json(accommodation),
        [`DELETE ${apiPath}`]: () => {
          saved = [];
          return { status: 204 };
        },
        'GET /accommodations': () => json(saved),
      });
      const { user, router } = renderApp(path);

      await user.click(
        await screen.findByRole('button', { name: 'Delete accommodation' }),
      );
      expect(requests.filter(({ method }) => method === 'DELETE')).toEqual([]);
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      expect(
        await screen.findByText('River Loft was deleted.'),
      ).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/app/accommodations');
      // The deleted page's history entry is replaced, so Back can't reopen it.
      expect(router.state.historyAction).toBe('REPLACE');
      expect(
        await screen.findByText('No accommodations yet'),
      ).toBeInTheDocument();
      // The detail entry is dropped without being refetched into a 404.
      expect(
        requests.filter(
          ({ method, path: requested }) =>
            method === 'GET' && requested === apiPath,
        ),
      ).toHaveLength(1);
    });

    it('deletes under StrictMode without refetching the detail or flashing not found', async () => {
      let saved = [accommodation];
      const { requests } = mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () =>
          saved.length > 0
            ? json(accommodation)
            : nestError(404, 'Accommodation not found'),
        [`DELETE ${apiPath}`]: () => {
          saved = [];
          return { status: 204 };
        },
        'GET /accommodations': () => json(saved),
      });
      const { user } = renderApp(path, { strict: true });
      await user.click(
        await screen.findByRole('button', { name: 'Delete accommodation' }),
      );
      const flashes = watchText('Accommodation not found');
      // StrictMode's mount replay may read the detail twice; only reads sent
      // from the delete on count.
      const sentBefore = requests.length;
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      expect(
        await screen.findByText('No accommodations yet'),
      ).toBeInTheDocument();
      expect(flashes()).toBe(false);
      expect(
        requests
          .slice(sentBefore)
          .filter(
            ({ method, path: requested }) =>
              method === 'GET' && requested === apiPath,
          ),
      ).toEqual([]);
    });

    it('shows a not-found state for a deleted accommodation', async () => {
      mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () => nestError(404, 'Accommodation not found'),
      });
      renderApp(path);

      expect(
        await screen.findByText('Accommodation not found'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Back to accommodations' }),
      ).toHaveAttribute('href', '/app/accommodations');
    });

    it('switches to the not-found state when a save finds it deleted', async () => {
      let deleted = false;
      mockApi({
        'GET /auth/me': () => json(testHost),
        [`GET ${apiPath}`]: () =>
          deleted
            ? nestError(404, 'Accommodation not found')
            : json(accommodation),
        [`PATCH ${apiPath}`]: () => {
          deleted = true;
          return nestError(404, 'Accommodation not found');
        },
      });
      const { user } = renderApp(path);

      await user.type(await screen.findByLabelText('Name'), '!');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));

      expect(
        await screen.findByText('Accommodation not found'),
      ).toBeInTheDocument();
    });

    it('says the save failed when a 404 save cannot be followed by a reload', async () => {
      let saveFailed = false;
      mockApi({
        'GET /auth/me': () => json(testHost),
        // 429 is never retried, so the reload fails at once.
        [`GET ${apiPath}`]: () =>
          saveFailed
            ? nestError(429, 'ThrottlerException: Too Many Requests')
            : json(accommodation),
        [`PATCH ${apiPath}`]: () => {
          saveFailed = true;
          return nestError(404, 'Accommodation not found');
        },
      });
      const { user } = renderApp(path);

      await user.type(await screen.findByLabelText('Name'), '!');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));

      expect(
        await screen.findByText(
          'Your changes were not saved. This accommodation could not be found, and may have been deleted.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Name')).toHaveValue('River Loft!');
    });
  });
});

/**
 * Reports whether `text` was ever in the document from now on, even if only
 * for one commit.
 */
function watchText(text: string) {
  let seen = false;
  const check = () => {
    if (document.body.textContent?.includes(text)) seen = true;
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  return () => {
    check();
    observer.disconnect();
    return seen;
  };
}
