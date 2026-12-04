import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, isApiError } from '@/api/errors';
import { json, mockApi, nestError, type MockResponse } from '@/test/mock-api';
import { hasIdField } from './public-context';
import {
  createInvitationStore,
  INVITATION_REQUEST_TIMEOUT_MS,
} from './public-invitation';

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const exchangePath = '/public/sessions/guest';

function createStore(path = '/guest') {
  return createInvitationStore<{ guestId: string }>({
    path,
    exchangePath,
    isSession: hasIdField('guestId'),
  });
}

/** Captures `token` from the bare link and returns the store. */
function storeWithToken(token: string) {
  const store = createStore();
  window.history.replaceState(null, '', `/guest#token=${token}`);
  store.capture();
  const invitation = store.current();
  if (!invitation) throw new Error('Invitation not captured');
  return { store, invitation };
}

/** Exchange responses in order; the last one repeats. */
function mockExchange(...responses: MockResponse[]) {
  let calls = 0;
  const api = mockApi({
    [`POST ${exchangePath}`]: () =>
      responses[Math.min(calls++, responses.length - 1)],
  });
  return {
    api,
    calls: () => calls,
  };
}

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the promise to reject');
}

describe('createInvitationStore capture', () => {
  it('captures only on the exact bare path, treating the path as literal text', () => {
    const store = createStore('/stay.guest');

    window.history.replaceState(null, '', '/stayXguest#token=other');
    store.capture();
    expect(store.current()).toBeUndefined();
    expect(window.location.hash).toBe('#token=other');

    window.history.replaceState(null, '', '/stay.guest/#token=secret');
    store.capture();
    expect(store.current()?.token).toBe('secret');
    expect(window.location.hash).toBe('');
  });

  it('ignores identity-scoped and longer paths', () => {
    const store = createStore();

    for (const path of ['/guest/abc', '/guests', '/x/guest']) {
      window.history.replaceState(null, '', `${path}#token=secret`);
      store.capture();
      expect(store.current()).toBeUndefined();
      expect(window.location.hash).toBe('#token=secret');
    }
  });

  it('removes the fragment but keeps the query string', () => {
    const store = createStore();
    window.history.replaceState(null, '', '/guest?lang=en#token=secret');

    store.capture();

    expect(store.current()?.token).toBe('secret');
    expect(window.location.pathname + window.location.search).toBe(
      '/guest?lang=en',
    );
    expect(window.location.hash).toBe('');
  });

  it('scrubs a fragment without a token and holds no invitation', () => {
    const store = createStore();
    window.history.replaceState(null, '', '/guest#other=value');

    store.capture();

    expect(store.current()).toBeUndefined();
    expect(window.location.hash).toBe('');
  });

  it('keeps a retained token when a fragment without one arrives', () => {
    const { store, invitation } = storeWithToken('kept');
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    window.history.replaceState(null, '', '/guest#section');

    window.dispatchEvent(new HashChangeEvent('hashchange'));

    expect(window.location.hash).toBe('');
    expect(store.current()).toBe(invitation);
    expect(invitation.token).toBe('kept');
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('counts captured links, not clears', () => {
    const store = createStore();
    expect(store.generation()).toBe(0);
    window.history.replaceState(null, '', '/guest#token=first');
    store.capture();
    expect(store.generation()).toBe(1);

    store.clear();
    window.history.replaceState(null, '', '/guest#other=value');
    store.capture();

    expect(store.generation()).toBe(1);
  });

  it('notifies subscribers when clear changes the current invitation', () => {
    const { store, invitation } = storeWithToken('secret');
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.clear({ token: 'someone-else' });
    expect(listener).not.toHaveBeenCalled();

    store.clear(invitation);
    expect(listener).toHaveBeenCalledOnce();
    store.clear();
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it('strips the token before a popstate listener registered earlier runs', () => {
    const store = createStore();
    window.history.replaceState(null, '', '/guest');
    const seen: string[] = [];
    const routerListener = () => seen.push(window.location.hash);
    window.addEventListener('popstate', routerListener);
    const unsubscribe = store.subscribe(() => undefined);
    try {
      window.history.replaceState(null, '', '/guest#token=secret');
      window.dispatchEvent(new PopStateEvent('popstate'));

      expect(seen).toEqual(['']);
      expect(store.current()?.token).toBe('secret');
    } finally {
      unsubscribe();
      window.removeEventListener('popstate', routerListener);
    }
  });

  it('drops the token on clear', () => {
    const { store, invitation } = storeWithToken('secret');

    store.clear();

    expect(store.current()).toBeUndefined();
    expect(invitation.token).toBeNull();
  });

  it('captures fragment changes while subscribed and removes its listener on unsubscribe', () => {
    const store = createStore();
    window.history.replaceState(null, '', '/guest');
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    window.history.replaceState(null, '', '/guest#token=next');

    window.dispatchEvent(new HashChangeEvent('hashchange'));

    expect(store.current()?.token).toBe('next');
    expect(window.location.hash).toBe('');
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    window.history.replaceState(null, '', '/guest#token=ignored');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(store.current()?.token).toBe('next');
    expect(window.location.hash).toBe('#token=ignored');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('keeps a newer invitation when an older exchange clears its own token', () => {
    const { store, invitation } = storeWithToken('old');
    window.history.replaceState(null, '', '/guest#token=new');
    store.capture();
    const newer = store.current();

    store.clear(invitation);

    expect(invitation.token).toBeNull();
    expect(store.current()).toBe(newer);
    expect(newer?.token).toBe('new');
  });
});

describe('createInvitationStore exchange', () => {
  it('waits for an earlier exchange before sending a newer token', async () => {
    const { store, invitation } = storeWithToken('old');
    let finish!: (response: MockResponse) => void;
    let requests = 0;
    mockApi({
      [`POST ${exchangePath}`]: () => {
        requests += 1;
        return requests === 1
          ? new Promise<MockResponse>((resolve) => {
              finish = resolve;
            })
          : json({ guestId: 'new-guest' });
      },
    });
    const oldExchange = store.exchange(invitation);
    await Promise.resolve();
    expect(requests).toBe(1);
    window.history.replaceState(null, '', '/guest#token=new');
    store.capture();
    const newExchange = store.exchange(store.current());
    await Promise.resolve();
    expect(requests).toBe(1);

    finish(json({ guestId: 'old-guest' }));

    expect(await oldExchange).toEqual({ guestId: 'old-guest' });
    expect(await newExchange).toEqual({ guestId: 'new-guest' });
    expect(requests).toBe(2);
  });

  it('sends the token as a bearer header once and drops it on success', async () => {
    const { store, invitation } = storeWithToken('secret');
    const fetchSpy = vi.fn((_url: string, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer secret' });
      return Promise.resolve(new Response(JSON.stringify({ guestId: 'g1' })));
    });
    vi.stubGlobal('fetch', fetchSpy);

    const [first, second] = await Promise.all([
      store.exchange(invitation),
      store.exchange(invitation),
    ]);

    expect(first).toEqual({ guestId: 'g1' });
    expect(second).toBe(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(invitation.token).toBeNull();
    // The resolved exchange is reused rather than sending a token again.
    expect(await store.exchange(invitation)).toBe(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, 'unauthorized'],
    [404, 'notFound'],
  ] as const)(
    'drops the token after a %i, so the link is never sent again',
    async (status, kind) => {
      const { store, invitation } = storeWithToken('revoked');
      const exchange = mockExchange(nestError(status, 'Rejected'));

      expect(
        isApiError(await rejection(store.exchange(invitation)), kind),
      ).toBe(true);
      expect(invitation.token).toBeNull();

      const retry = await rejection(store.exchange(invitation));
      expect(retry).toBeInstanceOf(ApiError);
      expect(isApiError(retry, 'notFound')).toBe(true);
      expect(exchange.calls()).toBe(1);
    },
  );

  it.each([
    ['rate limit', nestError(429, 'ThrottlerException: Too Many Requests')],
    ['server error', nestError(500, 'Internal server error')],
  ])(
    'keeps the token after a %s and retries with it',
    async (_name, failure) => {
      const { store, invitation } = storeWithToken('secret');
      const exchange = mockExchange(failure, json({ guestId: 'g1' }));

      await rejection(store.exchange(invitation));
      expect(invitation.token).toBe('secret');

      expect(await store.exchange(invitation)).toEqual({ guestId: 'g1' });
      expect(exchange.calls()).toBe(2);
      expect(invitation.token).toBeNull();
    },
  );

  it('keeps the token after a network failure and retries with it', async () => {
    const { store, invitation } = storeWithToken('secret');
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new Error('offline'))
          : Promise.resolve(new Response(JSON.stringify({ guestId: 'g1' })));
      }),
    );

    expect(
      isApiError(await rejection(store.exchange(invitation)), 'network'),
    ).toBe(true);
    expect(invitation.token).toBe('secret');

    expect(await store.exchange(invitation)).toEqual({ guestId: 'g1' });
    expect(calls).toBe(2);
  });

  it('reports an invitation without a token as lost access, without a request', async () => {
    const store = createStore();
    const api = mockApi({});

    const error = await rejection(store.exchange({ token: null }));

    expect(isApiError(error, 'notFound')).toBe(true);
    expect(api.requests).toHaveLength(0);
  });
  it('fails an unexpected exchange body as a server error and keeps the token for a retry', async () => {
    const { store, invitation } = storeWithToken('secret');
    const exchange = mockExchange({ status: 204 }, json({ guestId: 'g1' }));

    const error = await rejection(store.exchange(invitation));
    expect(isApiError(error, 'server')).toBe(true);
    expect(invitation.token).toBe('secret');
    expect(invitation.exchange).toBeUndefined();

    expect(await store.exchange(invitation)).toEqual({ guestId: 'g1' });
    expect(exchange.calls()).toBe(2);
  });

  it('ends after an exchange in flight, and a later exchange waits for the end', async () => {
    const { store, invitation } = storeWithToken('old');
    const order: string[] = [];
    let finish!: (response: MockResponse) => void;
    mockApi({
      [`POST ${exchangePath}`]: () => {
        order.push('exchange');
        return order.length === 1
          ? new Promise<MockResponse>((resolve) => {
              finish = resolve;
            })
          : json({ guestId: 'new-guest' });
      },
    });
    const oldExchange = store.exchange(invitation);
    await Promise.resolve();
    let finishEnd!: () => void;
    const ended = store.end(() => {
      order.push('end');
      return new Promise<void>((resolve) => {
        finishEnd = resolve;
      });
    });
    expect(invitation.token).toBeNull();
    expect(store.current()).toBeUndefined();
    window.history.replaceState(null, '', '/guest#token=new');
    store.capture();
    const newExchange = store.exchange(store.current());

    await Promise.resolve();
    expect(order).toEqual(['exchange']);
    finish(json({ guestId: 'old-guest' }));
    await oldExchange;
    await vi.waitFor(() => expect(order).toEqual(['exchange', 'end']));
    finishEnd();
    await ended;

    expect(await newExchange).toEqual({ guestId: 'new-guest' });
    expect(order).toEqual(['exchange', 'end', 'exchange']);
  });

  it('rejects end with the clearing error and still lets later exchanges run', async () => {
    const store = createStore();
    mockApi({ [`POST ${exchangePath}`]: () => json({ guestId: 'g1' }) });

    const failure = new Error('offline');
    expect(await rejection(store.end(() => Promise.reject(failure)))).toBe(
      failure,
    );

    window.history.replaceState(null, '', '/guest#token=next');
    store.capture();
    expect(await store.exchange(store.current())).toEqual({ guestId: 'g1' });
  });

  describe('request timeout', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Like fetch: a stalled request rejects only when its signal aborts. */
    function stallThenSucceed(stalled: number) {
      let calls = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init?: RequestInit) => {
          calls += 1;
          if (calls > stalled) {
            return Promise.resolve(
              new Response(JSON.stringify({ guestId: 'g1' })),
            );
          }
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          });
        }),
      );
      return () => calls;
    }

    it('fails a stalled exchange as a network error and keeps the token', async () => {
      vi.useFakeTimers();
      const { store, invitation } = storeWithToken('secret');
      const calls = stallThenSucceed(1);

      const failure = rejection(store.exchange(invitation));
      await vi.advanceTimersByTimeAsync(INVITATION_REQUEST_TIMEOUT_MS);

      expect(isApiError(await failure, 'network')).toBe(true);
      expect(invitation.token).toBe('secret');
      expect(await store.exchange(invitation)).toEqual({ guestId: 'g1' });
      expect(calls()).toBe(2);
    });

    it('lets a later exchange run once a stalled session clear times out', async () => {
      vi.useFakeTimers();
      const store = createStore();
      stallThenSucceed(1);

      const ended = rejection(
        store.end((signal) =>
          fetch('/api/public/sessions/guest', { method: 'DELETE', signal }),
        ),
      );
      window.history.replaceState(null, '', '/guest#token=next');
      store.capture();
      const exchange = store.exchange(store.current());
      await vi.advanceTimersByTimeAsync(INVITATION_REQUEST_TIMEOUT_MS);

      expect(isApiError(await ended, 'network')).toBe(true);
      expect(await exchange).toEqual({ guestId: 'g1' });
    });
  });

  it('reports a missing invitation as lost access, without a request', async () => {
    const store = createStore();
    const api = mockApi({});

    const error = await rejection(store.exchange(undefined));

    expect(isApiError(error, 'notFound')).toBe(true);
    expect(api.requests).toHaveLength(0);
  });
});
