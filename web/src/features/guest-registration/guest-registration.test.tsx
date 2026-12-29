import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createBrowserRouter, createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BookingDetail,
  GuestBookingContext,
  GuestInput,
} from '@/api/types';
import { queryKeys } from '@/api/query-keys';
import { ApiError } from '@/api/errors';
import { routes } from '@/app/routes';
import { createQueryClient } from '@/app/query-client';
import { json, mockApi, nestError } from '@/test/mock-api';
import { renderApp, testHost } from '@/test/render-app';
import { guestInvitations } from './guest-session';
import { GuestForm } from './GuestForm';
import { GUEST_RECHECK_INTERVAL_MS } from './GuestPage';
import { guestSchema } from './guest-schema';

const guestId = 'a'.repeat(24);
const bookingId = 'e'.repeat(24);
const otherBookingId = 'b'.repeat(24);
const details: GuestInput = {
  surname: 'Smith',
  givenNames: 'Jane',
  dateOfBirth: '1990-02-28',
  citizenshipCode: 'USA',
  purposeCode: '10',
  documentNumber: 'ID123',
  visaNumber: '',
  permanentHomeAddress: 'Home address',
  hasPermanentResidenceInCzechRepublic: false,
};
/** The booking as the guest link shows it while a guest can be added. */
const context: GuestBookingContext = {
  bookingId,
  accommodationName: 'River Loft',
  checkIn: '2030-01-01',
  checkOut: '2030-01-03',
  newGuests: 'available',
};

/** The booking once every registration is submitted. */
const fullContext: GuestBookingContext = { ...context, newGuests: 'full' };

afterEach(() => {
  guestInvitations.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Moves the clock past the gap that spaces out background identity checks. */
function passRecheckInterval() {
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + GUEST_RECHECK_INTERVAL_MS + 1);
}

/** Answers No to permanent residence, which reveals purpose and visa. */
function fill(values: GuestInput = details) {
  fireEvent.click(screen.getByRole('radio', { name: 'No' }));
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'string') {
      const labels: Record<string, string> = {
        surname: 'Last Name',
        givenNames: 'First Name',
        dateOfBirth: 'Date of Birth',
        citizenshipCode: 'Citizenship',
        purposeCode: 'Purpose of Stay in the Czech Republic',
        documentNumber: 'Passport or ID Number',
        visaNumber: 'Visa Number',
        permanentHomeAddress: 'Permanent Home Address',
      };
      fireEvent.change(screen.getByLabelText(new RegExp(`^${labels[name]}`)), {
        target: { value },
      });
    }
  }
}

const guestPath = `/guest/${bookingId}`;

describe('Guest registration', () => {
  it('captures a new invitation when only the fragment changes on the unavailable page', async () => {
    window.history.replaceState(null, '', '/guest');
    mockApi({
      'POST /public/sessions/guest': () => {
        expect(window.location.hash).toBe('');
        return json({ bookingId });
      },
      'GET /public/guest/booking': () => json(context),
    });
    const router = createBrowserRouter(routes);
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    try {
      await screen.findByText(/This registration link is unavailable/);

      act(() => {
        window.location.hash = '#token=new-invitation';
      });

      expect(await screen.findByText('River Loft')).toBeInTheDocument();
      expect(window.location.hash).toBe('');
      expect(window.location.pathname).toBe(guestPath);
    } finally {
      router.dispose();
    }
  });

  it('scrubs the fragment before exchange and exchanges once under StrictMode', async () => {
    window.history.replaceState(null, '', '/guest#token=private-invitation');
    guestInvitations.capture();
    expect(window.location.hash).toBe('');
    const exchange = vi.fn();
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      expect(window.location.hash).toBe('');
      if (url.endsWith('/sessions/guest')) {
        exchange(init);
        return Promise.resolve(new Response(JSON.stringify({ bookingId })));
      }
      return Promise.resolve(new Response(JSON.stringify(context)));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = createQueryClient();
    const router = createMemoryRouter(routes, { initialEntries: ['/guest'] });
    render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    );
    await screen.findByLabelText('Last Name');
    expect(exchange).toHaveBeenCalledTimes(1);
    expect(exchange.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: { Authorization: 'Bearer private-invitation' },
    });
    expect(router.state.location.pathname).toBe(guestPath);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('marks every guest field except the visa number as required', async () => {
    mockApi({ 'GET /public/guest/booking': () => json(context) });
    renderApp(guestPath);
    const lastName = await screen.findByRole('textbox', { name: 'Last Name' });
    expect(lastName).toHaveAttribute('aria-required', 'true');
    expect(
      screen.getByRole('radiogroup', {
        name: 'Do you have permanent residence in the Czech Republic?',
      }),
    ).toHaveAttribute('aria-required', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'No' }));
    for (const label of [
      'First Name',
      'Date of Birth',
      'Permanent Home Address',
      'Citizenship',
      'Passport or ID Number',
      'Purpose of Stay in the Czech Republic',
    ]) {
      expect(screen.getByLabelText(label)).toHaveAttribute(
        'aria-required',
        'true',
      );
    }
    expect(
      screen.getByLabelText('Visa Number (if applicable)'),
    ).not.toHaveAttribute('aria-required');
  });

  it('requires a permanent-residence answer and hides purpose and visa until No', async () => {
    const onSave = vi.fn();
    render(<GuestForm onSave={onSave} />);
    expect(screen.getByRole('radio', { name: 'Yes' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'No' })).not.toBeChecked();
    expect(
      screen.queryByLabelText('Purpose of Stay in the Czech Republic'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Visa Number (if applicable)'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    const residence = screen.getByRole('radiogroup', {
      name: 'Do you have permanent residence in the Czech Republic?',
    });
    await waitFor(() =>
      expect(residence).toHaveAttribute('aria-invalid', 'true'),
    );
    expect(residence).toHaveAccessibleDescription('This field is required.');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('drops purpose and visa from the save when the guest answers Yes', async () => {
    const onSave = vi.fn(() => Promise.resolve(undefined));
    render(
      <GuestForm
        details={{ ...details, visaNumber: 'V123' }}
        onSave={onSave}
      />,
    );
    expect(screen.getByRole('radio', { name: 'No' })).toBeChecked();
    expect(
      screen.getByLabelText('Purpose of Stay in the Czech Republic'),
    ).toHaveValue('10');
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    expect(
      screen.queryByLabelText('Purpose of Stay in the Czech Republic'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Visa Number (if applicable)'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const expected: Partial<GuestInput> = {
      ...details,
      hasPermanentResidenceInCzechRepublic: true,
    };
    delete expected.purposeCode;
    delete expected.visaNumber;
    expect(onSave).toHaveBeenCalledWith(expected, null);
  });

  it('explains to the guest why the registration is required', async () => {
    mockApi({ 'GET /public/guest/booking': () => json(context) });
    renderApp(guestPath);
    expect(
      await screen.findByText(/This registration is a legal requirement/),
    ).toHaveTextContent(/City of Pilsen and Czech Foreign Police\.$/);
    expect(
      screen.getByText('Thank you for your understanding.'),
    ).toBeInTheDocument();
  });

  it('submits a guest, confirms without showing any details, and offers an empty form for the next', async () => {
    const api = mockApi({
      'GET /public/guest/booking': () => json(context),
      'POST /public/guest/registrations': () => json({ bookingId }, 201),
    });
    const { user } = renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    expect(
      screen.getByText(/Fill in the form once for each guest/),
    ).toBeInTheDocument();
    fill();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText('The registration has been submitted.');
    expect(
      api.requests.find((request) => request.method === 'POST')?.body,
    ).toEqual(details);
    expect(screen.queryByLabelText('Last Name')).not.toBeInTheDocument();
    expect(screen.queryByText(/Smith|Jane|ID123/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add another guest' }));
    expect(screen.getByLabelText('Last Name')).toHaveValue('');
    expect(
      screen.queryByText(/Fill in the form once for each guest/),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Last Name')).not.toBeInTheDocument();

    // A reload shows nothing of the submission either.
    cleanup();
    renderApp(guestPath);
    expect(await screen.findByLabelText('Last Name')).toHaveValue('');
    expect(api.requests.some((request) => request.method === 'PUT')).toBe(
      false,
    );
  });

  it.each(['network', 500, 429] as const)(
    'restores the exchanged identity on reload after the first context read fails with %s',
    async (failure) => {
      window.history.replaceState(null, '', '/guest#token=reload-invitation');
      guestInvitations.capture();
      let failed = true;
      const api = mockApi({
        'POST /public/sessions/guest': () => json({ bookingId }),
        'GET /public/guest/booking': () => {
          if (!failed) return json(context);
          if (failure === 'network') throw new Error('offline');
          return nestError(failure, 'Transient failure');
        },
      });
      const { router } = renderApp('/guest');
      await screen.findByRole('button', { name: 'Try again' });
      expect(router.state.location.pathname).toBe(guestPath);
      expect(window.location.hash).toBe('');
      expect(api.requests.map(({ method }) => method)).toEqual(['POST', 'GET']);

      const reloadPath = router.state.location.pathname;
      cleanup();
      guestInvitations.clear();
      failed = false;
      renderApp(reloadPath);
      expect(await screen.findByText('River Loft')).toBeInTheDocument();
      expect(api.requests.map(({ method }) => method)).toEqual([
        'POST',
        'GET',
        'GET',
      ]);
    },
  );

  it('keeps the form quiet, focused and drafted when a deferred background check fails', async () => {
    let rejectCheck!: (cause: Error) => void;
    const read = vi
      .fn()
      .mockResolvedValueOnce(json(context))
      .mockImplementationOnce(
        () =>
          new Promise<never>((_resolve, reject) => {
            rejectCheck = reject;
          }),
      )
      .mockResolvedValue(json(fullContext));
    mockApi({ 'GET /public/guest/booking': read });
    const { user } = renderApp(guestPath);
    const surname = await screen.findByLabelText('Last Name');
    await user.click(surname);
    await user.type(surname, 'Unsaved draft');
    passRecheckInterval();
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(surname).toHaveFocus();

    await act(async () => {
      rejectCheck(new Error('offline'));
      await Promise.resolve();
    });
    // A transient background failure leaves the loaded form alone.
    expect(
      screen.queryByText(/Could not reach Hostbot/),
    ).not.toBeInTheDocument();
    expect(surname).toHaveFocus();
    expect(surname).toHaveValue('Unsaved draft');

    passRecheckInterval();
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    await act(async () => {
      await Promise.resolve();
    });
    expect(surname).toHaveFocus();
    expect(surname).toHaveValue('Unsaved draft');
  });

  it.each([429, 500])(
    'shows no error banner when a background check gets %s',
    async (status) => {
      let reads = 0;
      mockApi({
        'GET /public/guest/booking': () => {
          reads += 1;
          return reads === 1 ? json(context) : nestError(status, 'Transient');
        },
      });
      renderApp(guestPath);
      await screen.findByLabelText('Last Name');
      fireEvent.change(screen.getByLabelText('Last Name'), {
        target: { value: 'Draft' },
      });
      passRecheckInterval();
      fireEvent(window, new Event('focus'));
      await waitFor(() => expect(reads).toBe(2));
      await act(async () => {
        await Promise.resolve();
      });
      expect(
        screen.queryByRole('button', { name: 'Try again' }),
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText('Last Name')).toHaveValue('Draft');
    },
  );

  it.each(['/guest', '/guest/'])(
    'does not read an existing guest session from the bare %s route',
    async (path) => {
      const api = mockApi({
        'GET /public/guest/booking': () => json(context),
      });
      const { router } = renderApp(path);
      await screen.findByText(/This registration link is unavailable/);
      expect(router.state.location.pathname).toBe(path);
      expect(api.requests).toHaveLength(0);
      expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
    },
  );

  it.each([
    {
      failure: 'network',
      full: false,
      event: 'focus',
      message: /Could not reach Hostbot/,
    },
    {
      failure: 500,
      full: false,
      event: 'visibilitychange',
      message: /Something went wrong on our side/,
    },
    {
      failure: 429,
      full: true,
      event: 'focus',
      message: /Too many attempts/,
    },
  ] as const)(
    'recovers the page (full: $full) after an initial $failure error on $event',
    async ({ failure, full, event, message }) => {
      let failed = true;
      const api = mockApi({
        'GET /public/guest/booking': () => {
          if (!failed) return json(full ? fullContext : context);
          if (failure === 'network') throw new Error('offline');
          return nestError(failure, 'Transient failure');
        },
      });
      renderApp(guestPath);
      await screen.findByText(message);
      expect(api.requests).toHaveLength(1);
      failed = false;
      fireEvent(event === 'focus' ? window : document, new Event(event));
      if (full) {
        expect(
          await screen.findByText(
            /All guests of this booking are registered\./,
          ),
        ).toBeInTheDocument();
      } else {
        expect(await screen.findByLabelText('Last Name')).toHaveValue('');
      }
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Try again' }),
      ).not.toBeInTheDocument();
      expect(api.requests).toHaveLength(2);
    },
  );

  it('sends one identity check when a tab return fires both focus and visibilitychange', async () => {
    let resolveCheck!: (response: ReturnType<typeof json>) => void;
    const read = vi
      .fn()
      .mockResolvedValueOnce(json(context))
      .mockImplementationOnce(
        () =>
          new Promise<ReturnType<typeof json>>((resolve) => {
            resolveCheck = resolve;
          }),
      )
      .mockResolvedValue(json(context));
    mockApi({ 'GET /public/guest/booking': read });
    renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    passRecheckInterval();
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    await act(async () => {
      resolveCheck(json(context));
      await Promise.resolve();
    });
    expect(read).toHaveBeenCalledTimes(2);
    passRecheckInterval();
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  });

  it('spaces background identity checks to protect the shared rate limit', async () => {
    const api = mockApi({
      'GET /public/guest/booking': () => json(context),
    });
    renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    // Returning right after the load, and again soon after, sends nothing.
    fireEvent(window, new Event('focus'));
    fireEvent(document, new Event('visibilitychange'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.requests).toHaveLength(1);
    passRecheckInterval();
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(api.requests).toHaveLength(2));
    fireEvent(window, new Event('focus'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.requests).toHaveLength(2);
  });

  it('aborts an in-flight background check when the session ends', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(json(context))
      .mockImplementation(() => new Promise<never>(() => undefined));
    mockApi({
      'GET /public/guest/booking': read,
      'DELETE /public/sessions/guest': () => ({ status: 204 }),
    });
    const { user } = renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    passRecheckInterval();
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(fetch).mock.calls;
    const checkSignal = calls.at(-1)?.[1]?.signal;
    expect(checkSignal?.aborted).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    await screen.findByText(/The guests you registered stay registered/);
    expect(checkSignal?.aborted).toBe(true);
  });

  it('offers citizenship as named countries and saves the selected code', async () => {
    const onSave = vi.fn().mockResolvedValue(null);
    render(<GuestForm details={details} onSave={onSave} />);
    const citizenship = screen.getByRole('combobox', { name: /^Citizenship/ });
    expect(citizenship).toHaveValue('USA');
    expect(
      screen.getByRole('option', { name: 'United States of America' }),
    ).toHaveProperty('selected', true);
    const names = Array.from(
      citizenship.querySelectorAll('option'),
      (option) => option.textContent ?? '',
    ).slice(1);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
    fireEvent.change(citizenship, { target: { value: 'CZE' } });
    expect(
      screen.getByRole('option', { name: 'Czech Republic' }),
    ).toHaveProperty('selected', true);
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ citizenshipCode: 'CZE' });
  });

  it('offers purpose of stay as labels in code order and saves the selected code', async () => {
    const onSave = vi.fn().mockResolvedValue(null);
    render(<GuestForm details={details} onSave={onSave} />);
    const purpose = screen.getByRole('combobox', {
      name: /^Purpose of Stay in the Czech Republic/,
    });
    expect(purpose).toHaveValue('10');
    expect(screen.getByRole('option', { name: 'Tourism' })).toHaveProperty(
      'selected',
      true,
    );
    const codes = Array.from(
      purpose.querySelectorAll('option'),
      (option) => option.value,
    );
    expect(codes).toEqual([
      '',
      '00',
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
      '07',
      '10',
      '11',
      '12',
      '13',
      '27',
      '38',
      '52',
      '93',
      '99',
    ]);
    fireEvent.change(purpose, { target: { value: '27' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ purposeCode: '27' });
  });

  it('ignores an unsupported purpose once the guest has Czech permanent residence', () => {
    const resident = {
      ...details,
      purposeCode: '15',
      hasPermanentResidenceInCzechRepublic: true,
    };
    const result = guestSchema.safeParse(resident);
    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty('purposeCode');
  });

  it('validates required fields, codes and real dates without sending requests', async () => {
    const onSave = vi.fn();
    render(<GuestForm onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText('Review the highlighted fields.');
    expect(screen.getByLabelText('Last Name')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(onSave).not.toHaveBeenCalled();
    for (const invalid of [
      { citizenshipCode: 'us' },
      { citizenshipCode: 'XXX' },
      { citizenshipCode: '' },
      { purposeCode: 'A1' },
      { purposeCode: '08' },
      { purposeCode: '' },
      { dateOfBirth: '2026-02-30' },
      { documentNumber: ' ' },
      { permanentHomeAddress: ' ' },
      { surname: 'x'.repeat(101) },
    ]) {
      expect(guestSchema.safeParse({ ...details, ...invalid }).success).toBe(
        false,
      );
    }
  });

  it('never exposes or writes another booking after a cookie switch', async () => {
    let current = context;
    const api = mockApi({
      'GET /public/guest/booking': () => json(current),
    });
    renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    current = { ...context, bookingId: otherBookingId };
    passRecheckInterval();
    fireEvent(window, new Event('focus'));
    await screen.findByText(/This registration link is unavailable/);
    expect(screen.queryByLabelText('Last Name')).not.toBeInTheDocument();
    expect(api.requests.every((request) => request.method === 'GET')).toBe(
      true,
    );
  });

  it('rejects a mismatched route on initial restoration', async () => {
    mockApi({
      'GET /public/guest/booking': () =>
        json({ ...context, bookingId: otherBookingId }),
    });
    renderApp(guestPath);
    await screen.findByText(/This registration link is unavailable/);
    expect(screen.queryByLabelText('Last Name')).not.toBeInTheDocument();
    expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
  });

  it('shows the unavailable notice and drops the token when the exchange is rejected', async () => {
    window.history.replaceState(null, '', '/guest#token=revoked');
    guestInvitations.capture();
    const api = mockApi({
      'POST /public/sessions/guest': () =>
        nestError(404, 'Registration not found'),
    });
    renderApp('/guest');

    expect(
      await screen.findByText(/This registration link is unavailable/),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(guestInvitations.current()?.token ?? null).toBeNull();
    expect(api.requests).toHaveLength(1);
  });

  it('retries an exchange network failure from memory after the fragment is removed', async () => {
    window.history.replaceState(null, '', '/guest#token=retry-invitation');
    guestInvitations.capture();
    let exchanges = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith('/sessions/guest')) {
          expect(init?.headers).toMatchObject({
            Authorization: 'Bearer retry-invitation',
          });
          exchanges += 1;
          return exchanges === 1
            ? Promise.reject(new Error('offline'))
            : Promise.resolve(new Response(JSON.stringify({ bookingId })));
        }
        return Promise.resolve(new Response(JSON.stringify(context)));
      }),
    );
    const { user } = renderApp('/guest');
    await screen.findByText(/Could not reach Hostbot/);
    expect(window.location.hash).toBe('');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByLabelText('Last Name');
    expect(exchanges).toBe(2);
  });

  it('does not restore private context when a read completes after ending the session', async () => {
    let resolveRead!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.endsWith('/sessions/guest')
          ? Promise.resolve(new Response(null, { status: 204 }))
          : new Promise<ReturnType<typeof json>>((resolve) => {
              resolveRead = resolve;
            }),
      ),
    );
    const { user } = renderApp(guestPath);
    await user.click(await screen.findByRole('button', { name: 'Finish' }));
    await screen.findByText(/The guests you registered stay registered/);
    await act(async () => {
      resolveRead(new Response(JSON.stringify(context)));
      await Promise.resolve();
    });
    expect(screen.queryByText('River Loft')).not.toBeInTheDocument();
  });

  it('clears the cookie after an exchange that was already pending when the session ended', async () => {
    window.history.replaceState(null, '', '/guest#token=pending-invitation');
    guestInvitations.capture();
    let resolveExchange!: (response: Response) => void;
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push(`${init?.method} ${url}`);
        return init?.method === 'POST'
          ? new Promise<ReturnType<typeof json>>((resolve) => {
              resolveExchange = resolve;
            })
          : Promise.resolve(new Response(null, { status: 204 }));
      }),
    );
    const { user } = renderApp('/guest');
    await user.click(await screen.findByRole('button', { name: 'Finish' }));
    expect(calls).toEqual(['POST /api/public/sessions/guest']);
    await act(async () => {
      resolveExchange(new Response(JSON.stringify({ bookingId })));
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(calls).toEqual([
        'POST /api/public/sessions/guest',
        'DELETE /api/public/sessions/guest',
      ]),
    );
    expect(screen.queryByLabelText('Last Name')).not.toBeInTheDocument();
  });

  it('preserves a host draft while refreshing and reviewing a conflicting registration', async () => {
    const onSave = vi.fn(() => Promise.reject(new ApiError('conflict', 409)));
    const onReload = vi.fn(() => Promise.resolve());
    const view = render(
      <GuestForm details={details} onSave={onSave} onReload={onReload} />,
    );
    fireEvent.change(screen.getByLabelText('Last Name'), {
      target: { value: 'Draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Refresh and review latest saved details',
      }),
    );
    await waitFor(() => expect(onReload).toHaveBeenCalledOnce());
    view.rerender(
      <GuestForm
        details={{ ...details, surname: 'Saved elsewhere' }}
        onSave={onSave}
        onReload={onReload}
      />,
    );
    await screen.findByText('Saved elsewhere');
    expect(screen.getByLabelText('Last Name')).toHaveValue('Draft');

    // A second conflict hides the earlier review until the host reloads again.
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    await screen.findByRole('button', {
      name: 'Refresh and review latest saved details',
    });
    expect(screen.queryByText('Saved elsewhere')).not.toBeInTheDocument();
  });

  it('refreshes pristine cached fields but preserves dirty fields when new details arrive', () => {
    const onSave = vi.fn(() => Promise.resolve());
    const view = render(<GuestForm details={details} onSave={onSave} />);
    expect(screen.getByLabelText('Last Name')).toHaveValue('Smith');
    view.rerender(
      <GuestForm
        details={{ ...details, surname: 'Refreshed' }}
        onSave={onSave}
      />,
    );
    expect(screen.getByLabelText('Last Name')).toHaveValue('Refreshed');
    fireEvent.change(screen.getByLabelText('Last Name'), {
      target: { value: 'Dirty draft' },
    });
    view.rerender(
      <GuestForm
        details={{ ...details, surname: 'Newer stored name' }}
        onSave={onSave}
      />,
    );
    expect(screen.getByLabelText('Last Name')).toHaveValue('Dirty draft');
  });

  it('does not replace a just-saved draft with details that arrived during submission', async () => {
    let resolveSave!: () => void;
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const view = render(<GuestForm details={details} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Last Name'), {
      target: { value: 'Saved draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    view.rerender(
      <GuestForm
        details={{ ...details, surname: 'Older background response' }}
        onSave={onSave}
      />,
    );
    await act(async () => {
      resolveSave();
      await Promise.resolve();
    });
    expect(screen.getByLabelText('Last Name')).toHaveValue('Saved draft');
  });

  it.each([401, 404])(
    'shows a generic unavailable state for %s',
    async (status) => {
      mockApi({
        'GET /public/guest/booking': () =>
          nestError(status, 'Internal access reason'),
      });
      renderApp(guestPath);
      await screen.findByText(/This registration link is unavailable/);
      expect(
        screen.queryByText('Internal access reason'),
      ).not.toBeInTheDocument();
    },
  );

  it('offers explicit retry after 429 without automatic loops', async () => {
    let limited = true;
    const api = mockApi({
      'GET /public/guest/booking': () =>
        limited ? nestError(429, 'Limited') : json(context),
    });
    const { user } = renderApp(guestPath);
    await screen.findByText(/Too many attempts/);
    expect(api.requests).toHaveLength(1);
    limited = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByLabelText('Last Name');
  });

  it('keeps the draft on a failed save and clears private data on end session', async () => {
    const api = mockApi({
      'GET /public/guest/booking': () => json(context),
      'POST /public/guest/registrations': () => {
        throw new Error('offline');
      },
      'DELETE /public/sessions/guest': () => ({ status: 204 }),
    });
    const { user, queryClient } = renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    fill({ ...details, surname: 'Unsaved' });
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText(/Could not reach Hostbot/);
    expect(screen.getByLabelText('Last Name')).toHaveValue('Unsaved');
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    await screen.findByText(/The guests you registered stay registered/);
    expect(screen.queryByDisplayValue('Unsaved')).not.toBeInTheDocument();
    expect(api.requests.some((request) => request.method === 'DELETE')).toBe(
      true,
    );
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('prefills the host editor, saves through the host API, and refreshes booking progress', async () => {
    const bookingId = 'c'.repeat(24);
    const booking: BookingDetail = {
      id: bookingId,
      accommodationId: 'd'.repeat(24),
      accommodationName: 'River Loft',
      leadGuest: {
        id: 'f'.repeat(24),
        firstName: 'Jana',
        lastName: 'Nováková',
        status: 'pending',
      },
      checkIn: '2030-01-01',
      checkOut: '2030-01-03',
      status: 'open',
      guestCount: 2,
      submittedGuestCount: 1,
      hasActiveGuestLink: false,
      createdAt: '2026-01-01',
      guestRegistrations: [
        {
          id: guestId,
          author: 'guest',
          details,
          submittedAt: '2026-07-15T14:00:00.000Z',
          updatedAt: '2026-07-15T14:00:00.000Z',
        },
      ],
    };
    const api = mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET /bookings/${bookingId}`]: () => json(booking),
      [`GET /bookings/${bookingId}/guests/${guestId}`]: () =>
        json(booking.guestRegistrations[0]),
      [`PUT /bookings/${bookingId}/guests/${guestId}`]: (body: unknown) =>
        json({
          ...booking.guestRegistrations[0],
          details: body,
          updatedAt: '2026-07-15T15:00:00.000Z',
        }),
    });
    const { user, queryClient } = renderApp(
      `/app/bookings/${bookingId}/guests/${guestId}`,
    );
    await screen.findByLabelText('Last Name');
    expect(screen.getByLabelText('Last Name')).toHaveValue('Smith');
    fireEvent.change(screen.getByLabelText('Last Name'), {
      target: { value: 'Host correction' },
    });
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText('Your registration has been saved.');
    expect(
      api.requests.find((request) => request.method === 'PUT')?.body,
    ).toEqual({
      ...details,
      surname: 'Host correction',
      expectedUpdatedAt: '2026-07-15T14:00:00.000Z',
    });
    await waitFor(() =>
      expect(
        api.requests.filter(
          (request) => request.path === `/bookings/${bookingId}`,
        ),
      ).toHaveLength(2),
    );
    expect(
      queryClient.getQueryData(
        queryKeys.host.guest(testHost.id, bookingId, guestId),
      ),
    ).toMatchObject({ details: { surname: 'Host correction' } });
  });

  it('adds a guest from the host’s empty form, then hands over to its editor', async () => {
    const bookingId = 'c'.repeat(24);
    const newId = 'e'.repeat(24);
    const booking = {
      accommodationName: 'River Loft',
      checkIn: '2030-01-01',
      checkOut: '2030-01-03',
      status: 'open',
    };
    const added = {
      id: newId,
      author: 'host',
      details: { ...details, hasPermanentResidenceInCzechRepublic: true },
      submittedAt: '2026-07-15T14:00:00.000Z',
      updatedAt: '2026-07-15T14:00:00.000Z',
    };
    const api = mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET /bookings/${bookingId}`]: () => json(booking),
      [`POST /bookings/${bookingId}/guests`]: () => json(added, 201),
      [`GET /bookings/${bookingId}/guests/${newId}`]: () => json(added),
    });
    const { user } = renderApp(`/app/bookings/${bookingId}/guests/new`);

    expect(
      await screen.findByRole('heading', { name: 'Add a guest' }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('Last Name')).toHaveValue('');
    fill();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));

    expect(await screen.findByText('Guest added.')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Guest registration' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Last Name')).toHaveValue(details.surname);
    const post = api.requests.find((request) => request.method === 'POST');
    expect(post?.path).toBe(`/bookings/${bookingId}/guests`);
    expect(post?.body).not.toHaveProperty('expectedUpdatedAt');
  });

  it('keeps the host’s draft when the booking is full', async () => {
    const bookingId = 'c'.repeat(24);
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET /bookings/${bookingId}`]: () =>
        json({
          accommodationName: 'River Loft',
          checkIn: '2030-01-01',
          checkOut: '2030-01-03',
          status: 'open',
        }),
      [`POST /bookings/${bookingId}/guests`]: () =>
        json(
          {
            statusCode: 409,
            message: 'All guests of this booking are already registered.',
            code: 'BOOKING_FULL',
          },
          409,
        ),
    });
    const { user } = renderApp(`/app/bookings/${bookingId}/guests/new`);

    await screen.findByLabelText('Last Name');
    fill();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));

    expect(
      await screen.findByText(
        /All guests of this booking are already registered/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Last Name')).toHaveValue(details.surname);
  });

  it('starts the host lead guest page from the stored names and saves through the lead route', async () => {
    const bookingId = 'c'.repeat(24);
    const leadGuest = {
      id: 'f'.repeat(24),
      firstName: 'Jana',
      lastName: 'Nováková',
      status: 'pending',
    } as const;
    const api = mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET /bookings/${bookingId}`]: () =>
        json({
          accommodationName: 'River Loft',
          checkIn: '2030-01-01',
          checkOut: '2030-01-03',
          status: 'open',
          leadGuest,
        }),
      [`GET /bookings/${bookingId}/lead-guest`]: () => json(leadGuest),
      [`PUT /bookings/${bookingId}/lead-guest`]: (body: unknown) =>
        json({
          ...leadGuest,
          status: 'submitted',
          author: 'host',
          details: body,
          updatedAt: '2026-07-15T14:00:00.000Z',
        }),
    });
    const { user } = renderApp(`/app/bookings/${bookingId}/lead-guest`);

    expect(
      await screen.findByRole('heading', { name: 'Lead guest registration' }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('Last Name')).toHaveValue('Nováková');
    expect(screen.getByLabelText('First Name')).toHaveValue('Jana');

    fill();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));

    await screen.findByText('Your registration has been saved.');
    expect(
      api.requests.find((request) => request.method === 'PUT'),
    ).toMatchObject({
      path: `/bookings/${bookingId}/lead-guest`,
      body: { ...details, expectedUpdatedAt: null },
    });
  });

  it('shows a closed booking registration read-only', async () => {
    const bookingId = 'c'.repeat(24);
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET /bookings/${bookingId}`]: () =>
        json({
          accommodationName: 'River Loft',
          checkIn: '2030-01-01',
          checkOut: '2030-01-03',
          status: 'completed',
        }),
      [`GET /bookings/${bookingId}/guests/${guestId}`]: () =>
        json({ id: guestId, status: 'submitted', details }),
    });
    renderApp(`/app/bookings/${bookingId}/guests/${guestId}`);
    await screen.findByText(/Registration details are read-only/);
    expect(
      screen.queryByText(/This registration is a legal requirement/),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Last Name')).toHaveValue('Smith');
    expect(screen.getByLabelText('Last Name')).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Save registration' }),
    ).not.toBeInTheDocument();
  });

  it('rejects a cookie switch between invitation exchange and the first context read', async () => {
    window.history.replaceState(null, '', '/guest#token=guest-a-invitation');
    guestInvitations.capture();
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        requests.push(`${init?.method} ${url}`);
        return Promise.resolve(
          new Response(
            JSON.stringify(
              url.endsWith('/sessions/guest')
                ? { bookingId }
                : { ...context, bookingId: otherBookingId },
            ),
          ),
        );
      }),
    );
    const { router } = renderApp('/guest');
    await screen.findByText(/This registration link is unavailable/);
    expect(router.state.location.pathname).toBe(guestPath);
    expect(screen.queryByLabelText('Last Name')).not.toBeInTheDocument();
    expect(requests.some((request) => request.endsWith('/registrations'))).toBe(
      false,
    );
  });

  it('makes the host form read-only when a rejected save reveals the booking closed', async () => {
    const bookingId = 'c'.repeat(24);
    let closed = false;
    mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET /bookings/${bookingId}`]: () =>
        json({
          accommodationName: 'River Loft',
          checkIn: '2030-01-01',
          checkOut: '2030-01-03',
          status: closed ? 'completed' : 'open',
        }),
      [`GET /bookings/${bookingId}/guests/${guestId}`]: () =>
        json({ id: guestId, status: 'submitted', details }),
      [`PUT /bookings/${bookingId}/guests/${guestId}`]: () => {
        closed = true;
        return nestError(404, 'Booking not found');
      },
    });
    const { user } = renderApp(`/app/bookings/${bookingId}/guests/${guestId}`);
    await screen.findByLabelText('Last Name');
    fireEvent.change(screen.getByLabelText('Last Name'), {
      target: { value: 'Draft' },
    });
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText(/Registration details are read-only/);
    expect(screen.getByLabelText('Last Name')).toHaveValue('Draft');
    expect(screen.getByLabelText('Last Name')).toBeDisabled();
  });

  it('retries a host save after a 409 with the version it reloaded', async () => {
    const bookingId = 'c'.repeat(24);
    const first = '2026-07-15T14:00:00.000Z';
    const second = '2026-07-15T15:00:00.000Z';
    let registration = {
      id: guestId,
      status: 'submitted',
      details,
      updatedAt: first,
    };
    let puts = 0;
    const api = mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET /bookings/${bookingId}`]: () =>
        json({
          id: bookingId,
          accommodationName: 'River Loft',
          checkIn: '2030-01-01',
          checkOut: '2030-01-03',
          status: 'open',
          guestRegistrations: [registration],
        }),
      [`GET /bookings/${bookingId}/guests/${guestId}`]: () =>
        json(registration),
      [`PUT /bookings/${bookingId}/guests/${guestId}`]: (body: unknown) => {
        puts += 1;
        if (puts === 1) {
          // The coordinator replaced the details after the host page loaded.
          registration = {
            ...registration,
            details: { ...details, surname: 'Guest correction' },
            updatedAt: second,
          };
          return nestError(409, 'Modified');
        }
        return json({ ...registration, details: body, updatedAt: 'next' });
      },
    });
    const { user } = renderApp(`/app/bookings/${bookingId}/guests/${guestId}`);
    await screen.findByLabelText('Last Name');
    fireEvent.change(screen.getByLabelText('Last Name'), {
      target: { value: 'Host draft' },
    });
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await user.click(
      await screen.findByRole('button', {
        name: 'Refresh and review latest saved details',
      }),
    );
    await screen.findByText('Guest correction');
    expect(screen.getByLabelText('Last Name')).toHaveValue('Host draft');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText('Your registration has been saved.');
    const bodies = api.requests
      .filter((request) => request.method === 'PUT')
      .map((request) => request.body);
    expect(bodies).toEqual([
      expect.objectContaining({
        surname: 'Host draft',
        expectedUpdatedAt: first,
      }),
      expect.objectContaining({
        surname: 'Host draft',
        expectedUpdatedAt: second,
      }),
    ]);
  });

  it('shows the unavailable notice on a new guest save 404 without another read', async () => {
    const api = mockApi({
      'GET /public/guest/booking': () => json(context),
      'POST /public/guest/registrations': () => nestError(404, 'Gone'),
    });
    const { user } = renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    fill();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText(/This registration link is unavailable/);
    expect(screen.queryByLabelText('Last Name')).not.toBeInTheDocument();
    expect(api.requests.map((r) => r.method)).toEqual(['GET', 'POST']);
  });

  it('saves against the version the draft was based on, not a later refresh', async () => {
    const onSave = vi.fn(() => Promise.resolve(undefined));
    const view = render(
      <GuestForm details={details} version="T0" onSave={onSave} />,
    );
    fireEvent.change(screen.getByLabelText('Last Name'), {
      target: { value: 'Draft' },
    });
    view.rerender(
      <GuestForm
        details={{ ...details, surname: 'Newer' }}
        version="T1"
        onSave={onSave}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ surname: 'Draft' }),
        'T0',
      ),
    );
  });

  it('adopts a refreshed version while the form is pristine', async () => {
    const onSave = vi.fn(() => Promise.resolve(undefined));
    const view = render(
      <GuestForm details={details} version="T0" onSave={onSave} />,
    );
    view.rerender(
      <GuestForm
        details={{ ...details, surname: 'Newer' }}
        version="T1"
        onSave={onSave}
      />,
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Last Name')).toHaveValue('Newer'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ surname: 'Newer' }),
        'T1',
      ),
    );
  });

  it('does not let a background host refetch move the save precondition forward', async () => {
    const bookingId = 'c'.repeat(24);
    const first = '2026-07-15T14:00:00.000Z';
    let registration = {
      id: guestId,
      status: 'submitted',
      details,
      updatedAt: first,
    };
    const api = mockApi({
      'GET /auth/me': () => json(testHost),
      [`GET /bookings/${bookingId}`]: () =>
        json({
          id: bookingId,
          accommodationName: 'River Loft',
          checkIn: '2030-01-01',
          checkOut: '2030-01-03',
          status: 'open',
          guestRegistrations: [registration],
        }),
      [`GET /bookings/${bookingId}/guests/${guestId}`]: () =>
        json(registration),
      [`PUT /bookings/${bookingId}/guests/${guestId}`]: () =>
        nestError(409, 'Modified'),
    });
    const { user, queryClient } = renderApp(
      `/app/bookings/${bookingId}/guests/${guestId}`,
    );
    await screen.findByLabelText('Last Name');
    fireEvent.change(screen.getByLabelText('Last Name'), {
      target: { value: 'Host draft' },
    });
    // The coordinator replaces the details, then a reconnect refetches the slot.
    registration = {
      ...registration,
      details: { ...details, surname: 'Guest correction' },
      updatedAt: '2026-07-15T15:00:00.000Z',
    };
    await act(() =>
      queryClient.refetchQueries({
        queryKey: queryKeys.host.guest(testHost.id, bookingId, guestId),
      }),
    );
    expect(screen.getByLabelText('Last Name')).toHaveValue('Host draft');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByRole('button', {
      name: 'Refresh and review latest saved details',
    });
    const put = api.requests.find((request) => request.method === 'PUT');
    expect(put?.body).toMatchObject({
      surname: 'Host draft',
      expectedUpdatedAt: first,
    });
  });

  it('clears the invitation when the exchange resolves after the page unmounted', async () => {
    window.history.replaceState(null, '', '/guest#token=late-invitation');
    guestInvitations.capture();
    let resolveExchange!: (response: ReturnType<typeof json>) => void;
    mockApi({
      'POST /public/sessions/guest': () =>
        new Promise((resolve) => {
          resolveExchange = resolve;
        }),
    });
    renderApp('/guest');
    await waitFor(() => expect(resolveExchange).toBeDefined());
    const pending = guestInvitations.current()?.exchange;
    cleanup();
    await act(async () => {
      resolveExchange(json({ bookingId }));
      await pending;
    });
    expect(guestInvitations.current()).toBeUndefined();
  });
});

describe('Guest booking page when the booking fills up', () => {
  it('says the booking is full after the last guest is submitted', async () => {
    let current = context;
    const api = mockApi({
      'GET /public/guest/booking': () => json(current),
      'POST /public/guest/registrations': () => {
        current = fullContext;
        return json({ bookingId }, 201);
      },
    });
    const { user } = renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    fill();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText('The registration has been submitted.');
    // The re-read after the save says nobody else can be added.
    await screen.findByText(/All guests of this booking are registered\./);
    expect(
      screen.queryByRole('button', { name: 'Add another guest' }),
    ).not.toBeInTheDocument();
    expect(
      api.requests.filter((request) => request.method === 'GET'),
    ).toHaveLength(2);
  });

  it('opens a full booking on the notice, without a form', async () => {
    mockApi({ 'GET /public/guest/booking': () => json(fullContext) });
    renderApp(guestPath);
    expect(
      await screen.findByText(/All guests of this booking are registered\./),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Last Name')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add another guest' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    {
      code: 'BOOKING_FULL',
      message: /All guests of this booking are already registered/,
    },
    {
      code: 'DUPLICATE_DOCUMENT',
      message: /passport or ID number is already registered for this booking/,
    },
  ])('explains a $code save and keeps the draft', async ({ code, message }) => {
    mockApi({
      'GET /public/guest/booking': () => json(context),
      'POST /public/guest/registrations': () =>
        json({ statusCode: 409, error: 'Conflict', message: 'x', code }, 409),
    });
    const { user } = renderApp(guestPath);
    await screen.findByLabelText('Last Name');
    fill();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('Last Name')).toHaveValue('Smith');
    // Not a concurrent change, so reloading would not help.
    expect(
      screen.queryByRole('button', {
        name: 'Refresh and review latest saved details',
      }),
    ).not.toBeInTheDocument();
  });
});
