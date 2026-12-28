import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type {
  Accommodation,
  Booking,
  BookingDetail,
  GuestRegistration,
} from '@/api/types';
import {
  json,
  mockApi,
  nestError,
  type RecordedRequest,
} from '@/test/mock-api';
import { renderApp, testHost } from '@/test/render-app';

type User = ReturnType<typeof renderApp>['user'];

const accommodation: Accommodation = {
  id: '507f1f77bcf86cd799439011',
  name: 'River Loft',
  timeZone: 'Europe/Prague',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const leadGuest = {
  id: '9'.repeat(24),
  firstName: 'Jana',
  lastName: 'Nováková',
  status: 'pending',
} as const;

const booking: Booking = {
  id: '607f1f77bcf86cd799439022',
  accommodationId: accommodation.id,
  accommodationName: 'River Loft',
  externalReference: 'ABC-1',
  leadGuest,
  checkIn: '2026-08-10',
  checkOut: '2026-08-14',
  status: 'open',
  guestCount: 3,
  createdAt: '2026-01-02T00:00:00.000Z',
};

const slot = (
  id: string,
  submitted: boolean,
  overrides: Partial<GuestRegistration> = {},
): GuestRegistration => ({
  id,
  status: submitted ? 'submitted' : 'pending',
  updatedAt: '2026-02-01T00:00:00.000Z',
  ...(submitted && {
    submittedAt: '2026-02-01T10:00:00.000Z',
    details: {
      surname: 'Novak',
      givenNames: 'Jan',
      dateOfBirth: '1990-01-01',
      citizenshipCode: 'CZE',
      purposeCode: '01',
      hasPermanentResidenceInCzechRepublic: true,
    },
  }),
  ...overrides,
});

const G1 = 'a'.repeat(24);
const G2 = 'b'.repeat(24);
const G3 = 'c'.repeat(24);

const detail: BookingDetail = {
  ...booking,
  // The lead guest plus three extra guests.
  guestCount: 4,
  submittedGuestCount: 1,
  hasActiveGuestLink: false,
  guestRegistrations: [slot(G1, false), slot(G2, true), slot(G3, false)],
};

const detailPath = `/bookings/${booking.id}`;
const detailUrl = `/app/bookings/${booking.id}`;

const setDate = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function setGuestCount(user: User, value: string) {
  const field = screen.getByLabelText('Number of guests');
  await user.clear(field);
  await user.type(field, value);
}

const nonGet = (requests: RecordedRequest[]) =>
  requests.filter(({ method }) => method !== 'GET');

describe('bookings list', () => {
  it('links every booking to its detail page and offers a new booking', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /bookings': () => json([booking]),
    });
    renderApp('/app/bookings');

    await screen.findAllByRole('link', { name: /2026/ });
    const detailLinks = screen
      .getAllByRole('link', { name: /2026/ })
      .map((link) => link.getAttribute('href'));
    expect(detailLinks.length).toBeGreaterThan(0);
    expect(detailLinks.every((href) => href === detailUrl)).toBe(true);
    expect(screen.getByRole('link', { name: 'New booking' })).toHaveAttribute(
      'href',
      '/app/bookings/new',
    );
  });

  it('offers a new booking in the empty state too', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /bookings': () => json([]),
    });
    renderApp('/app/bookings');

    await screen.findByText('No bookings yet');
    expect(screen.getAllByRole('link', { name: 'New booking' })).toHaveLength(
      2,
    );
  });
});

describe('new booking', () => {
  async function fillValid(user: User) {
    await screen.findByLabelText('Accommodation');
    await user.selectOptions(
      screen.getByLabelText('Accommodation'),
      accommodation.id,
    );
    await user.type(screen.getByLabelText('First name'), 'Jana');
    await user.type(screen.getByLabelText('Last name'), ' Nováková ');
    setDate('Date of check-in', '2026-09-01');
    setDate('Date of check-out', '2026-09-05');
  }

  const leadGuestName = { firstName: 'Jana', lastName: 'Nováková' };

  it('creates a booking and shows the one-time coordinator link', async () => {
    const { requests } = mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json([accommodation]),
      [`POST /accommodations/${accommodation.id}/bookings`]: () =>
        json({ ...booking, coordinatorToken: 'secret-token' }, 201),
      'GET /bookings': () => json([booking]),
    });
    const { user, router, queryClient } = renderApp('/app/bookings/new');

    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create booking' }));

    const link = await screen.findByRole('textbox', {
      name: 'Coordinator link',
    });
    expect((link as HTMLInputElement).value).toContain(
      '/coordinator#token=secret-token',
    );
    expect(screen.getByText(/shown only once/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View booking' })).toHaveAttribute(
      'href',
      detailUrl,
    );
    expect(
      screen.getByRole('link', { name: 'Back to bookings' }),
    ).toHaveAttribute('href', '/app/bookings');

    expect(nonGet(requests)).toEqual([
      {
        method: 'POST',
        path: `/accommodations/${accommodation.id}/bookings`,
        body: {
          leadGuest: leadGuestName,
          checkIn: '2026-09-01',
          checkOut: '2026-09-05',
          guestCount: 1,
        },
      },
    ]);
    // Stays on the page, and the token is nowhere but the panel.
    expect(router.state.location.pathname).toBe('/app/bookings/new');
    expect(router.state.location.search + router.state.location.hash).toBe('');
    expect(
      JSON.stringify(
        queryClient
          .getQueryCache()
          .getAll()
          .map((q) => q.state),
      ),
    ).not.toContain('secret-token');
    // The mutation cache drops it too, once the page has taken it over.
    await waitFor(() =>
      expect(
        JSON.stringify(
          queryClient
            .getMutationCache()
            .getAll()
            .map((m) => m.state),
        ),
      ).not.toContain('secret-token'),
    );
  });

  it('sends a trimmed reference and guest count when given', async () => {
    const { requests } = mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json([accommodation]),
      [`POST /accommodations/${accommodation.id}/bookings`]: () =>
        json({ ...booking, coordinatorToken: 't' }, 201),
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp('/app/bookings/new');

    await fillValid(user);
    await user.type(screen.getByLabelText(/^Reference/), '  REF-9  ');
    await user.clear(screen.getByLabelText('Number of guests'));
    await user.type(screen.getByLabelText('Number of guests'), '4');
    await user.click(screen.getByRole('button', { name: 'Create booking' }));

    await screen.findByRole('textbox', { name: 'Coordinator link' });
    expect(nonGet(requests)[0]?.body).toEqual({
      leadGuest: leadGuestName,
      checkIn: '2026-09-01',
      checkOut: '2026-09-05',
      guestCount: 4,
      externalReference: 'REF-9',
    });
  });

  it('does not send when check-out is not after check-in', async () => {
    const { requests } = mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json([accommodation]),
    });
    const { user } = renderApp('/app/bookings/new');

    await fillValid(user);
    setDate('Date of check-out', '2026-09-01');
    await user.click(screen.getByRole('button', { name: 'Create booking' }));

    expect(
      await screen.findByText('Check-out must be after check-in.'),
    ).toBeInTheDocument();
    expect(nonGet(requests)).toEqual([]);
  });

  it('requires the lead guest, the accommodation, dates and a valid guest count', async () => {
    const { requests } = mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json([accommodation]),
    });
    const { user } = renderApp('/app/bookings/new');

    await screen.findByLabelText('Accommodation');
    await user.clear(screen.getByLabelText('Number of guests'));
    await user.type(screen.getByLabelText('Number of guests'), '51');
    await user.click(screen.getByRole('button', { name: 'Create booking' }));

    // The only accommodation is preselected, so the lead guest's two names
    // and the two dates are missing.
    expect(await screen.findAllByText('This field is required.')).toHaveLength(
      4,
    );
    expect(
      screen.getByRole('group', { name: 'Lead guest' }),
    ).toHaveAccessibleDescription(/coordinator link/);
    expect(
      screen.getByText('Enter a whole number from 1 to 50.'),
    ).toBeInTheDocument();
    expect(nonGet(requests)).toEqual([]);
  });

  it('keeps the draft and shows the server message on a 400', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json([accommodation]),
      [`POST /accommodations/${accommodation.id}/bookings`]: () =>
        nestError(400, ['checkOut must be after checkIn']),
    });
    const { user } = renderApp('/app/bookings/new');

    await fillValid(user);
    await user.type(screen.getByLabelText(/^Reference/), 'KEEP-ME');
    await user.click(screen.getByRole('button', { name: 'Create booking' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('checkOut must be after checkIn');
    expect(screen.getByLabelText('Date of check-in')).toHaveValue('2026-09-01');
    expect(screen.getByLabelText(/^Reference/)).toHaveValue('KEEP-ME');
    expect(screen.getByLabelText('Accommodation')).toHaveValue(
      accommodation.id,
    );
  });

  it('asks for an accommodation first when there are none', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json([]),
    });
    renderApp('/app/bookings/new');

    expect(
      await screen.findByText('Add an accommodation first'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Add accommodation' }),
    ).toHaveAttribute('href', '/app/accommodations/new');
    expect(screen.queryByLabelText('Date of check-in')).not.toBeInTheDocument();
  });
});

describe('booking detail', () => {
  const baseRoutes = (current: BookingDetail = detail) =>
    ({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(current),
    }) as const;

  it('shows not found for an unknown or malformed id', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => nestError(404, 'Booking not found'),
    });
    renderApp(detailUrl);

    expect(await screen.findByText('Booking not found')).toBeInTheDocument();
  });

  it('treats a 400 for a malformed id as not found', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /bookings/nope': () => nestError(400, 'Invalid id'),
    });
    renderApp('/app/bookings/nope');

    expect(await screen.findByText('Booking not found')).toBeInTheDocument();
  });

  it('summarizes the booking and disables Save while nothing changed', async () => {
    mockApi(baseRoutes());
    renderApp(detailUrl);

    expect(await screen.findByText('1 of 4 submitted')).toBeInTheDocument();
    expect(
      screen.getByText('Jana Nováková', { selector: 'dd' }),
    ).toBeInTheDocument();
    expect(screen.getByText('ABC-1', { selector: 'dd' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByLabelText('Date of check-in')).toHaveValue('2026-08-10');
  });

  it('sends only the changed field', async () => {
    const updated = { ...detail, externalReference: 'NEW-REF' };
    const { requests } = mockApi({
      ...baseRoutes(),
      [`PATCH ${detailPath}`]: () => json(updated),
      'GET /bookings': () => json([updated]),
    });
    const { user } = renderApp(detailUrl);

    const reference = await screen.findByLabelText(/^Reference/);
    await user.clear(reference);
    await user.type(reference, ' NEW-REF ');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Booking updated.')).toBeInTheDocument();
    expect(nonGet(requests)).toEqual([
      {
        method: 'PATCH',
        path: detailPath,
        body: { externalReference: 'NEW-REF' },
      },
    ]);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('sends both dates when only one changed', async () => {
    const { requests } = mockApi({
      ...baseRoutes(),
      [`PATCH ${detailPath}`]: () =>
        json({ ...detail, checkOut: '2026-08-16' }),
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp(detailUrl);

    await screen.findByLabelText('Date of check-out');
    setDate('Date of check-out', '2026-08-16');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByText('Booking updated.');
    expect(nonGet(requests)[0]?.body).toEqual({
      checkIn: '2026-08-10',
      checkOut: '2026-08-16',
    });
  });

  it('explains at once that an existing reference cannot be cleared', async () => {
    const { requests } = mockApi(baseRoutes());
    const { user } = renderApp(detailUrl);

    await user.clear(await screen.findByLabelText(/^Reference/));

    expect(
      await screen.findByText(/Clearing the reference is not supported yet/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(nonGet(requests)).toEqual([]);
  });

  it('needs a keep selection and a confirm before removing guest slots', async () => {
    const updated: BookingDetail = {
      ...detail,
      guestCount: 3,
      guestRegistrations: [slot(G2, true), slot(G3, false)],
    };
    const { requests } = mockApi({
      ...baseRoutes(),
      [`PATCH ${detailPath}`]: () => json(updated),
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp(detailUrl);

    await screen.findByLabelText('Number of guests');
    // Three guests: the lead guest, who always stays, plus two extra guests.
    await setGuestCount(user, '3');

    const keep = screen.getByRole('group', {
      name: 'Choose exactly 2 extra guest slots to keep',
    });
    const boxes = within(keep).getAllByRole('checkbox');
    // Submitted first, then pending in order: slots 1 and 2 are kept.
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([
      true,
      true,
      false,
    ]);
    expect(
      within(keep).getByText(/1 slot will be removed/),
    ).toBeInTheDocument();

    // Swap slot 1 for slot 3; keeping the wrong number blocks saving.
    await user.click(boxes[0]);
    expect(
      within(keep).getByText('Select exactly 2 (currently 1).'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await user.click(boxes[2]);

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(nonGet(requests)).toEqual([]);

    const confirm = screen.getByRole('group', {
      name: /Removing 1 guest slot/,
    });
    await user.click(
      within(confirm).getByRole('button', { name: 'Yes, save and remove' }),
    );

    expect(await screen.findByText('Booking updated.')).toBeInTheDocument();
    expect(nonGet(requests)).toEqual([
      {
        method: 'PATCH',
        path: detailPath,
        body: { guestCount: 3, guestRegistrationIds: [G2, G3] },
      },
    ]);
  });

  it('keeps only the lead guest when the count drops to one', async () => {
    const { requests } = mockApi({
      ...baseRoutes(),
      [`PATCH ${detailPath}`]: () =>
        json({ ...detail, guestCount: 1, guestRegistrations: [] }),
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp(detailUrl);

    await screen.findByLabelText('Number of guests');
    await setGuestCount(user, '1');
    const keep = screen.getByRole('group', {
      name: 'Only the lead guest stays',
    });
    expect(within(keep).queryAllByRole('checkbox')).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await user.click(
      within(
        screen.getByRole('group', { name: /Removing 3 guest slots/ }),
      ).getByRole('button', { name: 'Yes, save and remove' }),
    );

    expect(await screen.findByText('Booking updated.')).toBeInTheDocument();
    expect(nonGet(requests)[0]?.body).toEqual({
      guestCount: 1,
      guestRegistrationIds: [],
    });
  });

  it('highlights submitted slots that would be removed', async () => {
    mockApi(baseRoutes());
    const { user } = renderApp(detailUrl);

    await screen.findByLabelText('Number of guests');
    await setGuestCount(user, '2');
    const keep = screen.getByRole('group', {
      name: 'Choose exactly 1 extra guest slot to keep',
    });
    // Only the submitted slot is preselected.
    await user.click(within(keep).getAllByRole('checkbox')[0]);
    await user.click(within(keep).getAllByRole('checkbox')[1]);

    expect(
      within(keep).getByText(/has submitted details that will be deleted/),
    ).toBeInTheDocument();
  });

  it('shows a conflict with reload and keeps the draft', async () => {
    let loads = 0;
    const { requests } = mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => {
        loads += 1;
        return json(
          loads === 1 ? detail : { ...detail, checkOut: '2026-08-20' },
        );
      },
      [`PATCH ${detailPath}`]: () => nestError(409, 'Conflict'),
    });
    const { user } = renderApp(detailUrl);

    const reference = await screen.findByLabelText(/^Reference/);
    await user.clear(reference);
    await user.type(reference, 'DRAFT');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    const reload = await screen.findByRole('button', {
      name: 'Reload booking',
    });
    expect(nonGet(requests)).toHaveLength(1);

    await user.click(reload);

    await screen.findByText('Aug 10, 2026 – Aug 20, 2026');
    expect(screen.getByLabelText(/^Reference/)).toHaveValue('DRAFT');
    expect(
      screen.queryByRole('button', { name: 'Reload booking' }),
    ).not.toBeInTheDocument();
    // No automatic retry of the save.
    expect(nonGet(requests)).toHaveLength(1);
  });

  it('hides the edit form for a booking that is not open', async () => {
    mockApi(baseRoutes({ ...detail, status: 'completed' }));
    renderApp(detailUrl);

    expect(
      await screen.findByText(/no longer open, so it can no longer be edited/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Date of check-in')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Generate new coordinator link' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Generate guest link' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Revoke coordinator access' }),
    ).toBeInTheDocument();
  });

  describe('coordinator access', () => {
    const regeneratePath = `${detailPath}/regenerate-coordinator-token`;

    it('confirms before generating and shows the one-time link', async () => {
      const { requests } = mockApi({
        ...baseRoutes(),
        [`POST ${regeneratePath}`]: () => json({ coordinatorToken: 'fresh' }),
      });
      const { user } = renderApp(detailUrl);

      await user.click(
        await screen.findByRole('button', {
          name: 'Generate new coordinator link',
        }),
      );
      expect(nonGet(requests)).toEqual([]);
      expect(
        screen.getByText(/replaces the previous coordinator link/),
      ).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Yes, generate' }));

      const link = await screen.findByRole('textbox', {
        name: 'Coordinator link',
      });
      expect((link as HTMLInputElement).value).toContain(
        '/coordinator#token=fresh',
      );
      expect(nonGet(requests)).toEqual([
        { method: 'POST', path: regeneratePath, body: undefined },
      ]);
    });

    it('can be cancelled without a request', async () => {
      const { requests } = mockApi(baseRoutes());
      const { user } = renderApp(detailUrl);

      await user.click(
        await screen.findByRole('button', {
          name: 'Generate new coordinator link',
        }),
      );
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(nonGet(requests)).toEqual([]);
      const trigger = screen.getByRole('button', {
        name: 'Generate new coordinator link',
      });
      await waitFor(() => expect(trigger).toHaveFocus());
    });

    it('explains a 404 instead of saying the booking is missing', async () => {
      mockApi({
        ...baseRoutes(),
        [`POST ${regeneratePath}`]: () => nestError(404, 'Booking not found'),
      });
      const { user } = renderApp(detailUrl);

      await user.click(
        await screen.findByRole('button', {
          name: 'Generate new coordinator link',
        }),
      );
      await user.click(screen.getByRole('button', { name: 'Yes, generate' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('A link could not be issued.');
      expect(alert).toHaveTextContent(/check-in deadline has passed/);
      expect(alert).not.toHaveTextContent('could not be found');
    });

    it('revokes after confirming and notes the guest link is unaffected', async () => {
      const { requests } = mockApi({
        ...baseRoutes(),
        [`DELETE ${detailPath}/coordinator-access`]: () =>
          json({ revoked: true }),
      });
      const { user } = renderApp(detailUrl);

      await user.click(
        await screen.findByRole('button', {
          name: 'Revoke coordinator access',
        }),
      );
      expect(screen.getByText(/The guest link keeps working/)).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Yes, revoke' }));

      expect(
        await screen.findByText('Coordinator access revoked.'),
      ).toBeInTheDocument();
      expect(nonGet(requests)).toEqual([
        {
          method: 'DELETE',
          path: `${detailPath}/coordinator-access`,
          body: undefined,
        },
      ]);
    });
  });

  describe('guest registrations', () => {
    const rowFor = async (index: number) => {
      const section = await screen.findByRole('region', {
        name: 'Guest registrations',
      });
      return within(section).getAllByRole('listitem')[index];
    };

    it('lists slots with status, name and submission time', async () => {
      mockApi(baseRoutes());
      renderApp(detailUrl);

      const lead = await rowFor(0);
      expect(
        within(lead).getByText('Guest 1 · Lead guest'),
      ).toBeInTheDocument();
      expect(within(lead).getByText('Jana Nováková')).toBeInTheDocument();
      expect(within(lead).getByText('Pending')).toBeInTheDocument();
      expect(
        within(lead).getByRole('link', { name: 'View or edit registration' }),
      ).toHaveAttribute('href', `${detailUrl}/lead-guest`);

      const submitted = await rowFor(2);
      expect(within(submitted).getByText('Guest 3')).toBeInTheDocument();
      expect(within(submitted).getByText('Submitted')).toBeInTheDocument();
      expect(within(submitted).getByText('Jan Novak')).toBeInTheDocument();
      expect(within(submitted).getByText(/Submitted:/)).toBeInTheDocument();
      expect(within(await rowFor(1)).getByText('Pending')).toBeInTheDocument();
    });

    it('offers to clear submitted registrations only', async () => {
      mockApi(baseRoutes());
      renderApp(detailUrl);

      expect(
        within(await rowFor(2)).getByRole('button', {
          name: 'Clear registration',
        }),
      ).toBeInTheDocument();
      for (const pending of [0, 1]) {
        expect(
          within(await rowFor(pending)).queryByRole('button', {
            name: 'Clear registration',
          }),
        ).not.toBeInTheDocument();
      }
    });

    it('clears a registration after confirming and shows it pending', async () => {
      let current = detail;
      const { requests } = mockApi({
        ...baseRoutes(),
        [`GET ${detailPath}`]: () => json(current),
        [`DELETE ${detailPath}/guests/${G2}/registration`]: () => {
          current = {
            ...detail,
            submittedGuestCount: 0,
            guestRegistrations: [
              slot(G1, false),
              slot(G2, false),
              slot(G3, false),
            ],
          };
          return json(current.guestRegistrations[1]);
        },
      });
      const { user } = renderApp(detailUrl);

      const row = await rowFor(2);
      await user.click(
        within(row).getByRole('button', { name: 'Clear registration' }),
      );
      expect(within(row).getByText(/another guest can register/)).toBeVisible();
      expect(nonGet(requests)).toEqual([]);
      await user.click(within(row).getByRole('button', { name: 'Yes, clear' }));

      expect(
        await within(row).findByText('Registration cleared.'),
      ).toBeInTheDocument();
      expect(within(row).getByText('Pending')).toBeInTheDocument();
      expect(
        nonGet(requests).map(({ method, path }) => `${method} ${path}`),
      ).toEqual([`DELETE ${detailPath}/guests/${G2}/registration`]);
    });
  });

  describe('guest link', () => {
    const section = () => screen.findByRole('region', { name: 'Guest link' });

    it('generates the booking guest link after confirming and revokes it', async () => {
      let current = detail;
      const { requests } = mockApi({
        ...baseRoutes(),
        [`GET ${detailPath}`]: () => json(current),
        [`POST ${detailPath}/guest-link`]: () => {
          current = { ...detail, hasActiveGuestLink: true };
          return json({ guestLinkToken: 'guest-secret' });
        },
        [`DELETE ${detailPath}/guest-link`]: () => {
          current = detail;
          return json({ revoked: true });
        },
      });
      const { user } = renderApp(detailUrl);

      const region = await section();
      expect(
        within(region).getByText('There is no active guest link.'),
      ).toBeInTheDocument();
      await user.click(
        within(region).getByRole('button', { name: 'Generate guest link' }),
      );
      expect(
        within(region).getByText(/keep their registrations/),
      ).toBeVisible();
      expect(nonGet(requests)).toEqual([]);
      await user.click(
        within(region).getByRole('button', { name: 'Yes, generate' }),
      );

      const link = await within(region).findByRole('textbox', {
        name: 'Guest link',
      });
      expect((link as HTMLInputElement).value).toContain(
        '/guest#token=guest-secret',
      );
      expect(
        await within(region).findByText('The guest link is active.'),
      ).toBeInTheDocument();

      await user.click(
        within(region).getByRole('button', { name: 'Revoke guest link' }),
      );
      await user.click(
        within(region).getByRole('button', { name: 'Yes, revoke' }),
      );

      expect(
        await within(region).findByText('Guest link revoked.'),
      ).toBeInTheDocument();
      expect(
        nonGet(requests).map(({ method, path }) => `${method} ${path}`),
      ).toEqual([
        `POST ${detailPath}/guest-link`,
        `DELETE ${detailPath}/guest-link`,
      ]);
    });

    it('says when there is no guest link to revoke', async () => {
      mockApi({
        ...baseRoutes(),
        [`GET ${detailPath}`]: () =>
          json({ ...detail, hasActiveGuestLink: true }),
        [`DELETE ${detailPath}/guest-link`]: () =>
          nestError(404, 'Guest link not found'),
      });
      const { user } = renderApp(detailUrl);

      const region = await section();
      await user.click(
        await within(region).findByRole('button', {
          name: 'Revoke guest link',
        }),
      );
      await user.click(
        within(region).getByRole('button', { name: 'Yes, revoke' }),
      );

      expect(
        await within(region).findByText(
          'There is no active guest link to revoke.',
        ),
      ).toBeInTheDocument();
    });

    it('explains a 404 when generating the guest link', async () => {
      mockApi({
        ...baseRoutes(),
        [`POST ${detailPath}/guest-link`]: () =>
          nestError(404, 'Booking not found'),
      });
      const { user } = renderApp(detailUrl);

      const region = await section();
      await user.click(
        within(region).getByRole('button', { name: 'Generate guest link' }),
      );
      await user.click(
        within(region).getByRole('button', { name: 'Yes, generate' }),
      );

      expect(
        await within(region).findByText('A link could not be issued.'),
      ).toBeInTheDocument();
    });
  });
});

const bookingKey = ['host', testHost.id, 'bookings', booking.id];

describe('booking detail after a reload', () => {
  const moved: BookingDetail = {
    ...detail,
    checkOut: '2026-08-20',
    guestCount: 5,
    submittedGuestCount: 1,
    guestRegistrations: [
      ...detail.guestRegistrations,
      slot('d'.repeat(24), false),
    ],
  };

  it('follows the server for untouched fields and sends only the edit', async () => {
    let patches = 0;
    const { requests } = mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(patches === 0 ? detail : moved),
      [`PATCH ${detailPath}`]: () => {
        patches += 1;
        return patches === 1
          ? nestError(409, 'Conflict')
          : json({ ...moved, externalReference: 'DRAFT' });
      },
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp(detailUrl);

    const reference = await screen.findByLabelText(/^Reference/);
    await user.clear(reference);
    await user.type(reference, 'DRAFT');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await user.click(
      await screen.findByRole('button', { name: 'Reload booking' }),
    );

    await waitFor(() =>
      expect(screen.getByLabelText('Date of check-out')).toHaveValue(
        '2026-08-20',
      ),
    );
    expect(screen.getByLabelText('Number of guests')).toHaveValue(5);
    expect(screen.getByLabelText(/^Reference/)).toHaveValue('DRAFT');
    expect(
      screen.queryByRole('group', { name: /guest slots? to keep/ }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Booking updated.');
    expect(nonGet(requests).map(({ body }) => body)).toEqual([
      { externalReference: 'DRAFT' },
      { externalReference: 'DRAFT' },
    ]);
  });

  it('keeps Save disabled when the host edited nothing', async () => {
    let current = detail;
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(current),
    });
    const { queryClient } = renderApp(detailUrl);

    await screen.findByLabelText('Date of check-out');
    current = moved;
    await act(() => queryClient.refetchQueries({ queryKey: bookingKey }));

    await waitFor(() =>
      expect(screen.getByLabelText('Date of check-out')).toHaveValue(
        '2026-08-20',
      ),
    );
    expect(screen.getByLabelText('Number of guests')).toHaveValue(5);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('keeps the form and a draft when a background refetch fails', async () => {
    let failing = false;
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () =>
        failing ? nestError(400, 'bad') : json(detail),
    });
    const { user, queryClient } = renderApp(detailUrl);

    await user.type(await screen.findByLabelText(/^Reference/), '-DRAFT');
    failing = true;
    await act(() => queryClient.refetchQueries({ queryKey: bookingKey }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Reference/)).toHaveValue('ABC-1-DRAFT');
  });
});

describe('booking forms, further behavior', () => {
  const routes = (current: () => BookingDetail) =>
    ({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(current()),
    }) as const;

  it('sends no slot ids when the guest count increases', async () => {
    const { requests } = mockApi({
      ...routes(() => detail),
      [`PATCH ${detailPath}`]: () => json({ ...detail, guestCount: 5 }),
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp(detailUrl);

    await screen.findByLabelText('Number of guests');
    await setGuestCount(user, '5');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByText('Booking updated.');
    expect(nonGet(requests)[0]?.body).toEqual({ guestCount: 5 });
  });

  it('sends both dates when only check-in changed', async () => {
    const { requests } = mockApi({
      ...routes(() => detail),
      [`PATCH ${detailPath}`]: () => json({ ...detail, checkIn: '2026-08-11' }),
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp(detailUrl);

    await screen.findByLabelText('Date of check-in');
    setDate('Date of check-in', '2026-08-11');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByText('Booking updated.');
    expect(nonGet(requests)[0]?.body).toEqual({
      checkIn: '2026-08-11',
      checkOut: '2026-08-14',
    });
  });

  it('rechecks the session when a save gets a 401', async () => {
    const { requests } = mockApi({
      ...routes(() => detail),
      [`PATCH ${detailPath}`]: () => nestError(401, 'Unauthorized'),
    });
    const { user } = renderApp(detailUrl);

    await user.type(await screen.findByLabelText(/^Reference/), 'x');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(
        requests.filter(({ path }) => path === '/auth/me').length,
      ).toBeGreaterThan(1),
    );
  });

  it('returns focus to Save when a removal confirm is cancelled', async () => {
    mockApi(routes(() => detail));
    const { user } = renderApp(detailUrl);

    await screen.findByLabelText('Number of guests');
    await setGuestCount(user, '3');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    const confirm = screen.getByRole('group', {
      name: /Removing 1 guest slot/,
    });
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toHaveFocus(),
    );
  });

  describe('links', () => {
    const regeneratePath = `${detailPath}/regenerate-coordinator-token`;

    it('resets the copy state and shows the new link on regeneration', async () => {
      let issued = 0;
      mockApi({
        ...routes(() => detail),
        [`POST ${regeneratePath}`]: () => {
          issued += 1;
          return json({ coordinatorToken: `tok-${issued}` });
        },
      });
      const { user } = renderApp(detailUrl);

      const generate = async () => {
        await user.click(
          screen.getByRole('button', { name: 'Generate new coordinator link' }),
        );
        await user.click(screen.getByRole('button', { name: 'Yes, generate' }));
      };

      await screen.findByLabelText('Date of check-in');
      await generate();
      await screen.findByDisplayValue(/#token=tok-1$/);
      await user.click(screen.getByRole('button', { name: 'Copy link' }));
      expect(
        screen.getByRole('button', { name: 'Copied' }),
      ).toBeInTheDocument();

      await generate();
      await screen.findByDisplayValue(/#token=tok-2$/);
      expect(
        screen.getByRole('button', { name: 'Copy link' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
    });

    it('reloads the booking after a 404 so a closed booking hides the controls', async () => {
      let current = detail;
      const { requests } = mockApi({
        ...routes(() => current),
        [`POST ${regeneratePath}`]: () => {
          current = { ...detail, status: 'completed' };
          return nestError(404, 'Booking not found');
        },
      });
      const { user } = renderApp(detailUrl);

      await user.click(
        await screen.findByRole('button', {
          name: 'Generate new coordinator link',
        }),
      );
      await user.click(screen.getByRole('button', { name: 'Yes, generate' }));

      await waitFor(() =>
        expect(
          screen.queryByRole('button', {
            name: 'Generate new coordinator link',
          }),
        ).not.toBeInTheDocument(),
      );
      expect(
        requests.filter(
          ({ method, path }) => method === 'GET' && path === detailPath,
        ),
      ).toHaveLength(2);
    });

    it('words a 409 on link generation as a concurrent change', async () => {
      mockApi({
        ...routes(() => detail),
        [`POST ${regeneratePath}`]: () => nestError(409, 'Conflict'),
      });
      const { user } = renderApp(detailUrl);

      await user.click(
        await screen.findByRole('button', {
          name: 'Generate new coordinator link',
        }),
      );
      await user.click(screen.getByRole('button', { name: 'Yes, generate' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'changed at the same time',
      );
    });
  });

  it('keeps the created link when the accommodations refetch fails or empties', async () => {
    let mode: 'ok' | 'fail' | 'empty' = 'ok';
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () =>
        mode === 'ok'
          ? json([accommodation])
          : mode === 'fail'
            ? nestError(400, 'bad')
            : json([]),
      [`POST /accommodations/${accommodation.id}/bookings`]: () =>
        json({ ...booking, coordinatorToken: 'keep-me' }, 201),
      'GET /bookings': () => json([]),
    });
    const { user, queryClient } = renderApp('/app/bookings/new');

    await screen.findByLabelText('Accommodation');
    await user.selectOptions(
      screen.getByLabelText('Accommodation'),
      accommodation.id,
    );
    await user.type(screen.getByLabelText('First name'), 'Jana');
    await user.type(screen.getByLabelText('Last name'), 'Nováková');
    setDate('Date of check-in', '2026-09-01');
    setDate('Date of check-out', '2026-09-05');
    await user.click(screen.getByRole('button', { name: 'Create booking' }));
    await screen.findByDisplayValue(/#token=keep-me$/);

    const key = ['host', testHost.id, 'accommodations'];
    mode = 'fail';
    await act(() => queryClient.refetchQueries({ queryKey: key }));
    expect(screen.getByDisplayValue(/#token=keep-me$/)).toBeInTheDocument();

    mode = 'empty';
    await act(() => queryClient.refetchQueries({ queryKey: key }));
    expect(screen.getByDisplayValue(/#token=keep-me$/)).toBeInTheDocument();
  });

  it('keeps the create form and draft when a background refetch fails', async () => {
    let failing = false;
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () =>
        failing ? nestError(400, 'bad') : json([accommodation]),
    });
    const { user, queryClient } = renderApp('/app/bookings/new');

    await user.type(await screen.findByLabelText(/^Reference/), 'DRAFT');
    failing = true;
    await act(() =>
      queryClient.refetchQueries({
        queryKey: ['host', testHost.id, 'accommodations'],
      }),
    );

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Reference/)).toHaveValue('DRAFT');
  });
});

describe('after saving', () => {
  it('follows later server changes to fields that were just saved', async () => {
    let current = detail;
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(current),
      [`PATCH ${detailPath}`]: () => {
        current = {
          ...detail,
          checkOut: '2026-08-16',
          externalReference: 'NEW',
        };
        return json(current);
      },
      'GET /bookings': () => json([]),
    });
    const { user, queryClient } = renderApp(detailUrl);

    const reference = await screen.findByLabelText(/^Reference/);
    await user.clear(reference);
    await user.type(reference, '  NEW  ');
    setDate('Date of check-out', '2026-08-16');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Booking updated.');
    expect(screen.getByLabelText(/^Reference/)).toHaveValue('NEW');

    // Someone else moves check-out again.
    current = { ...current, checkOut: '2026-08-18' };
    await act(() => queryClient.refetchQueries({ queryKey: bookingKey }));

    await waitFor(() =>
      expect(screen.getByLabelText('Date of check-out')).toHaveValue(
        '2026-08-18',
      ),
    );
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });
});

describe('creating while the accommodations list changes', () => {
  it('still shows the link when the list empties mid-request', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let empty = false;
    mockApi({
      'GET /auth/me': () => json(testHost),
      'GET /accommodations': () => json(empty ? [] : [accommodation]),
      [`POST /accommodations/${accommodation.id}/bookings`]: async () => {
        await gate;
        return json({ ...booking, coordinatorToken: 'late' }, 201);
      },
      'GET /bookings': () => json([]),
    });
    const { user, queryClient } = renderApp('/app/bookings/new');

    await screen.findByLabelText('Accommodation');
    await user.selectOptions(
      screen.getByLabelText('Accommodation'),
      accommodation.id,
    );
    await user.type(screen.getByLabelText('First name'), 'Jana');
    await user.type(screen.getByLabelText('Last name'), 'Nováková');
    setDate('Date of check-in', '2026-09-01');
    setDate('Date of check-out', '2026-09-05');
    await user.click(screen.getByRole('button', { name: 'Create booking' }));

    empty = true;
    await act(() =>
      queryClient.refetchQueries({
        queryKey: ['host', testHost.id, 'accommodations'],
      }),
    );
    await screen.findByText('Add an accommodation first');

    release();
    await screen.findByDisplayValue(/#token=late$/);
  });
});

function gate() {
  let release: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { opened, release: () => release() };
}

describe('state isolation and ordering', () => {
  it('does not carry a draft or a link from one booking to another', async () => {
    const otherId = '707f1f77bcf86cd799439033';
    const other: BookingDetail = {
      ...detail,
      id: otherId,
      externalReference: 'B-REF',
      checkIn: '2026-10-01',
      checkOut: '2026-10-03',
      guestCount: 1,
      guestRegistrations: [slot('e'.repeat(24), false)],
    };
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(detail),
      [`GET /bookings/${otherId}`]: () => json(other),
      [`POST ${detailPath}/regenerate-coordinator-token`]: () =>
        json({ coordinatorToken: 'for-a' }),
    });
    const { user, router, queryClient } = renderApp(detailUrl);
    // Warm B's cache, so going there shows it at once rather than a loading
    // state that would unmount A's form anyway.
    queryClient.setQueryData(['host', testHost.id, 'bookings', otherId], other);

    await user.type(await screen.findByLabelText(/^Reference/), '-DRAFT');
    await user.click(
      screen.getByRole('button', { name: 'Generate new coordinator link' }),
    );
    await user.click(screen.getByRole('button', { name: 'Yes, generate' }));
    await screen.findByDisplayValue(/#token=for-a$/);

    await act(() => router.navigate(`/app/bookings/${otherId}`));

    await waitFor(() =>
      expect(screen.getByLabelText('Date of check-in')).toHaveValue(
        '2026-10-01',
      ),
    );
    expect(screen.getByLabelText(/^Reference/)).toHaveValue('B-REF');
    expect(screen.queryByDisplayValue(/#token=/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('blocks revoking while a coordinator link is being generated', async () => {
    const hold = gate();
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(detail),
      [`POST ${detailPath}/regenerate-coordinator-token`]: async () => {
        await hold.opened;
        return json({ coordinatorToken: 'slow' });
      },
    });
    const { user } = renderApp(detailUrl);

    await user.click(
      await screen.findByRole('button', {
        name: 'Generate new coordinator link',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Yes, generate' }));

    expect(
      screen.getByRole('button', { name: 'Revoke coordinator access' }),
    ).toBeDisabled();

    hold.release();
    await screen.findByDisplayValue(/#token=slow$/);
    expect(
      screen.getByRole('button', { name: 'Revoke coordinator access' }),
    ).toBeEnabled();
  });

  it('blocks revoking the guest link while it is being generated', async () => {
    const hold = gate();
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () =>
        json({ ...detail, hasActiveGuestLink: true }),
      [`POST ${detailPath}/guest-link`]: async () => {
        await hold.opened;
        return json({ guestLinkToken: 'slow-guest' });
      },
    });
    const { user } = renderApp(detailUrl);

    const region = await screen.findByRole('region', { name: 'Guest link' });
    await user.click(
      await within(region).findByRole('button', {
        name: 'Generate guest link',
      }),
    );
    await user.click(
      within(region).getByRole('button', { name: 'Yes, generate' }),
    );

    expect(
      within(region).getByRole('button', { name: 'Revoke guest link' }),
    ).toBeDisabled();

    hold.release();
    await within(region).findByDisplayValue(/#token=slow-guest$/);
    expect(
      within(region).getByRole('button', { name: 'Revoke guest link' }),
    ).toBeEnabled();
  });

  it('keeps saved values when an older fetch lands after the save', async () => {
    const hold = gate();
    let current = detail;
    let slowNext = false;
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: async () => {
        const snapshot = current;
        if (slowNext) {
          slowNext = false;
          await hold.opened;
        }
        return json(snapshot);
      },
      [`PATCH ${detailPath}`]: () => {
        current = { ...detail, externalReference: 'SAVED' };
        return json(current);
      },
      'GET /bookings': () => json([]),
    });
    const { user, queryClient } = renderApp(detailUrl);

    const reference = await screen.findByLabelText(/^Reference/);
    slowNext = true;
    void queryClient.refetchQueries({ queryKey: bookingKey });

    await user.clear(reference);
    await user.type(reference, 'SAVED');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Booking updated.');

    hold.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(screen.getByLabelText(/^Reference/)).toHaveValue('SAVED');
    expect(screen.getByText('SAVED', { selector: 'dd' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });
});

describe('saving', () => {
  it('is read-only while the request runs and then shows the saved values', async () => {
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(detail),
      [`PATCH ${detailPath}`]: async () => {
        await hold;
        return json({
          ...detail,
          checkOut: '2026-08-16',
          guestCount: 5,
          guestRegistrations: [
            ...detail.guestRegistrations,
            slot('f'.repeat(24), false),
          ],
        });
      },
      'GET /bookings': () => json([]),
    });
    const { user } = renderApp(detailUrl);

    await screen.findByLabelText('Date of check-out');
    setDate('Date of check-out', '2026-08-16');
    await setGuestCount(user, '5');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Date of check-out')).toBeDisabled(),
    );
    expect(screen.getByLabelText(/^Reference/)).toBeDisabled();
    expect(screen.getByLabelText('Number of guests')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeInTheDocument();

    release();
    await screen.findByText('Booking updated.');
    expect(screen.getByLabelText('Date of check-out')).toBeEnabled();
    expect(screen.getByLabelText('Date of check-out')).toHaveValue(
      '2026-08-16',
    );
    expect(screen.getByLabelText('Number of guests')).toHaveValue(5);
    expect(screen.getByLabelText(/^Reference/)).toBeEnabled();
  });

  it('puts focus back on Save after a failed save', async () => {
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET ${detailPath}`]: () => json(detail),
      [`PATCH ${detailPath}`]: () => nestError(400, ['bad']),
    });
    const { user } = renderApp(detailUrl);

    await user.type(await screen.findByLabelText(/^Reference/), 'x');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByRole('alert');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save changes' }),
      ).toHaveFocus(),
    );
  });
});
