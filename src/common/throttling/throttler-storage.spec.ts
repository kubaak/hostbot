import { ThrottlerStorageService } from '@nestjs/throttler';
import { DEFAULT_RATE_LIMIT, DEFAULT_THROTTLER } from './rate-limit.constants';

/**
 * Guards against a @nestjs/throttler regression (fixed in 6.7): when one
 * client's block expired, the in-memory storage cancelled every other client's
 * hit-expiry timers, so their hits never expired and they hit 429 spuriously.
 */
describe('ThrottlerStorageService', () => {
  const { limit, ttl } = DEFAULT_RATE_LIMIT;
  const blockDuration = ttl;

  let storage: ThrottlerStorageService;

  const hit = (key: string) =>
    storage.increment(key, ttl, limit, blockDuration, DEFAULT_THROTTLER);

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    storage = new ThrottlerStorageService();
  });

  afterEach(() => {
    storage.onApplicationShutdown();
    jest.useRealTimers();
  });

  it("keeps expiring one client's hits after another client's block ends", async () => {
    for (let i = 0; i <= limit; i++) {
      await hit('client-b');
    }
    expect((await hit('client-b')).isBlocked).toBe(true);

    // Client A's hit is still pending expiry when client B's block ends.
    jest.advanceTimersByTime(blockDuration / 2);
    await hit('client-a');

    jest.advanceTimersByTime(blockDuration / 2 + 1);
    expect((await hit('client-b')).isBlocked).toBe(false);

    jest.advanceTimersByTime(ttl);
    const clientA = await hit('client-a');

    expect(clientA.totalHits).toBe(1);
    expect(clientA.isBlocked).toBe(false);
  });
});
