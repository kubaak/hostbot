import type { GuestBookingContextResponseDto } from '../src/bookings/dto/guest-response.dto';
import type { CoordinatorBookingResponseDto } from '../src/bookings/dto/coordinator.dto';
import {
  createCoordinatorSession,
  GUEST_DETAILS,
  type TestAgent,
} from './guest-registration-fixtures';
import {
  type NotificationFixture,
  type NotificationTestContext,
  useNotificationTestContext,
} from './guest-registration-notification-fixtures';

export interface CoordinatorFixture extends NotificationFixture {
  coordinatorAgent: TestAgent;
}

export interface CoordinatorTestContext extends Omit<
  NotificationTestContext,
  'setUp'
> {
  /** The host's booking, one guest's browser and a coordinator session. */
  /** `extraGuests` besides the lead guest; one by default. */
  setUp: (extraGuests?: number) => Promise<CoordinatorFixture>;
  registrationPath: (guestId: string) => string;
  /** The coordinator adds a registration; returns the response. */
  coordinatorAdd: (
    fixture: CoordinatorFixture,
    details?: Record<string, unknown>,
  ) => ReturnType<TestAgent['post']>;
  coordinatorBooking: (
    fixture: CoordinatorFixture,
  ) => Promise<CoordinatorBookingResponseDto>;
  coordinatorSlot: (
    fixture: CoordinatorFixture,
    guestId: string,
  ) => Promise<CoordinatorBookingResponseDto['guestRegistrations'][number]>;
  guestContext: (
    guestAgent: TestAgent,
  ) => Promise<GuestBookingContextResponseDto>;
}

/** Registers the Jest hooks for a coordinator suite; see the notification context. */
export function useCoordinatorTestContext(
  hostEmail: string,
): CoordinatorTestContext {
  const context = useNotificationTestContext(hostEmail);

  async function setUp(extraGuests = 1): Promise<CoordinatorFixture> {
    const fixture = await context.setUp({ extraGuests });
    const coordinatorAgent = await createCoordinatorSession(
      context.app(),
      fixture.rawCoordinatorToken,
    );

    return { ...fixture, coordinatorAgent };
  }

  function registrationPath(guestId: string): string {
    return `/api/public/coordinator/guests/${guestId}/registration`;
  }

  function coordinatorAdd(
    fixture: CoordinatorFixture,
    details: Record<string, unknown> = {},
  ) {
    return fixture.coordinatorAgent
      .post('/api/public/coordinator/guests')
      .send({ ...GUEST_DETAILS, ...details });
  }

  async function coordinatorBooking(
    fixture: CoordinatorFixture,
  ): Promise<CoordinatorBookingResponseDto> {
    const response = await fixture.coordinatorAgent.get(
      '/api/public/coordinator/booking',
    );
    expect(response.status).toBe(200);

    return response.body as CoordinatorBookingResponseDto;
  }

  async function coordinatorSlot(fixture: CoordinatorFixture, guestId: string) {
    const slot = (await coordinatorBooking(fixture)).guestRegistrations.find(
      ({ id }) => id === guestId,
    );
    expect(slot).toBeDefined();
    return slot!;
  }

  async function guestContext(
    guestAgent: TestAgent,
  ): Promise<GuestBookingContextResponseDto> {
    const response = await guestAgent.get('/api/public/guest/booking');
    expect(response.status).toBe(200);

    return response.body as GuestBookingContextResponseDto;
  }

  return {
    ...context,
    setUp,
    registrationPath,
    coordinatorAdd,
    coordinatorBooking,
    coordinatorSlot,
    guestContext,
  };
}
