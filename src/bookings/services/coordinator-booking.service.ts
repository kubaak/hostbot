import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import type {
  BookingDocument,
  GuestRegistration,
} from '../schemas/booking.schema';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import { GuestSlotService } from './guest-slot.service';
import { isGuestWritten } from './registration-visibility';
import {
  duplicateDocumentConflict,
  registrationConflict,
  registrationNotFound,
} from './registration-errors';
import { GuestRegistrationNotifier } from '../../notifications/guest-registration-notifier';
import {
  CoordinatorBookingResponseDto,
  GuestLinkTokenResponseDto,
} from '../dto/coordinator.dto';
import { CoordinatorGuestSubmissionDto, GuestDto } from '../dto/guest.dto';
import { GuestRegistrationResponseDto } from '../dto/guest-response.dto';
import { LeadGuestResponseDto } from '../dto/lead-guest.dto';

interface CoordinatorAccessContext {
  tokenHash: string;
  booking: BookingDocument;
}

/**
 * Application service for public coordinator operations.
 *
 * Coordinator access is scoped to one booking. The coordinator may read and
 * write guest details unless they are guest-written: of those it sees only
 * the guest's name, and can replace or release them unseen (ADR 0001,
 * ADR 0002). The lead guest is the coordinator themselves: guests never
 * write it, so the coordinator reads and writes it in full (ADR 0003).
 */
@Injectable()
export class CoordinatorBookingService {
  constructor(
    private readonly repository: BookingRepository,
    private readonly mapper: BookingMapper,
    private readonly accessService: BookingAccessService,
    private readonly guestSlotService: GuestSlotService,
    private readonly notifier: GuestRegistrationNotifier,
  ) {}

  /**
   * Validates a coordinator token during public session exchange.
   *
   * Returns the booking the token gives access to, and the expiration used
   * for the coordinator HttpOnly cookie.
   */
  async validateToken(
    coordinatorToken: string,
  ): Promise<{ bookingId: string; expiresAt: Date }> {
    const { booking } = await this.findCoordinatorAccessContext(
      coordinatorToken,
      new Date(),
    );

    return {
      bookingId: booking._id.toString(),
      expiresAt: booking.coordinatorAccess.expiresAt,
    };
  }

  /**
   * Returns the coordinator-facing booking representation.
   */
  async getBooking(
    coordinatorToken: string,
  ): Promise<CoordinatorBookingResponseDto> {
    const now = new Date();

    const { booking } = await this.findCoordinatorAccessContext(
      coordinatorToken,
      now,
    );

    return this.mapper.toCoordinatorBookingResponse(booking, now);
  }

  /**
   * Generates or replaces the booking's guest link. The old link stops
   * submitting registrations; those already submitted are kept.
   *
   * The repository rechecks coordinator authorization and expiration
   * during the atomic write.
   */
  async generateGuestLink(
    coordinatorToken: string,
  ): Promise<GuestLinkTokenResponseDto> {
    const { booking, tokenHash: coordinatorTokenHash } =
      await this.findCoordinatorAccessContext(coordinatorToken, new Date());

    const expectedExpiresAt = booking.coordinatorAccess.expiresAt;

    const writeTime = new Date();

    const { rawToken: guestLinkToken, access } =
      this.accessService.createGuestLinkAccess(writeTime, expectedExpiresAt);

    const rotated = await this.repository.rotateGuestLinkByCoordinator(
      coordinatorTokenHash,
      expectedExpiresAt,
      access,
      writeTime,
    );

    if (!rotated) {
      throw registrationNotFound();
    }

    return Object.assign(new GuestLinkTokenResponseDto(), { guestLinkToken });
  }

  /**
   * Revokes the guest link, so it submits nothing more. Registrations
   * already submitted are kept.
   */
  async revokeGuestLink(
    coordinatorToken: string,
  ): Promise<{ revoked: boolean }> {
    const revoked = await this.repository.revokeGuestLinkByCoordinator(
      this.accessService.hashToken(coordinatorToken),
      new Date(),
    );

    if (!revoked) {
      throw registrationNotFound();
    }

    return { revoked: true };
  }

  /**
   * Returns a submitted registration to pending, removing its details
   * unseen, e.g. for a guest who registered twice or made a mistake: the
   * guest then submits again. A pending one is a 404 like any other miss.
   */
  async releaseGuestRegistration(
    coordinatorToken: string,
    guestId: string,
  ): Promise<{ released: boolean }> {
    const released =
      await this.repository.releaseGuestRegistrationByCoordinator(
        this.accessService.hashToken(coordinatorToken),
        this.toObjectId(guestId),
        new Date(),
      );

    if (!released) {
      throw registrationNotFound();
    }

    return { released: true };
  }

  /**
   * Returns one guest registration with its details, when the coordinator
   * may see them: pending, or written by the coordinator or the host. A
   * guest-written registration gets the uniform 404; the coordinator can
   * only replace it, which needs no read.
   */
  async getGuestRegistration(
    coordinatorToken: string,
    guestId: string,
  ): Promise<GuestRegistrationResponseDto> {
    const guestObjectId = this.toObjectId(guestId);

    const booking = await this.repository.findGuestRegistrationForCoordinator(
      this.accessService.hashToken(coordinatorToken),
      guestObjectId,
      new Date(),
    );

    const slot = booking?.guestRegistrations[0];

    if (!slot?._id.equals(guestObjectId)) {
      throw registrationNotFound();
    }

    return this.mapper.toGuestRegistrationResponse(slot);
  }

  /**
   * A coordinator's submission or correction of one guest registration,
   * or, with `replaceGuestDetails`, a replacement of guest-written details.
   *
   * The repository repeats all coordinator authorization conditions during
   * the atomic write. Writing over guest-written details without the replace
   * flag, a stale `expectedUpdatedAt`, or a lost race is a 409; lost access
   * is the uniform 404.
   */
  async writeGuestRegistration(
    coordinatorToken: string,
    guestId: string,
    dto: CoordinatorGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    const guestObjectId = this.toObjectId(guestId);

    const { booking, tokenHash } = await this.findCoordinatorAccessContext(
      coordinatorToken,
      new Date(),
    );

    const slot = this.findSlotOrNotFound(booking, guestObjectId);
    const replaceGuestDetails = dto.replaceGuestDetails === true;

    if (isGuestWritten(slot) && !replaceGuestDetails) {
      throw new ConflictException(
        'This registration was filled in by the guest. Its details can only be replaced.',
      );
    }

    const expectedUpdatedAt = this.guestSlotService.assertExpectedUpdatedAt(
      slot,
      dto.expectedUpdatedAt,
    );

    const details = this.guestSlotService.createGuestDetails(dto);

    const result = await this.repository.updateGuestRegistrationByCoordinator(
      tokenHash,
      guestObjectId,
      details,
      new Date(),
      expectedUpdatedAt,
      replaceGuestDetails,
    );

    if (!result) {
      throw await this.explainFailedWrite(
        coordinatorToken,
        guestObjectId,
        details.documentKey,
      );
    }

    // Best-effort and not awaited, like the guest's own writes.
    void this.notifier.notify({
      booking: result.booking,
      guestId: guestObjectId,
      outcome: result.outcome,
      writer: 'coordinator',
    });

    return this.mapper.toGuestRegistrationResponse(
      this.findSlotOrNotFound(result.booking, guestObjectId),
    );
  }

  /** The lead guest's registration, with its details. */
  async getLeadGuest(coordinatorToken: string): Promise<LeadGuestResponseDto> {
    const booking = await this.repository.findLeadGuestForCoordinator(
      this.accessService.hashToken(coordinatorToken),
      new Date(),
    );

    if (!booking) {
      throw registrationNotFound();
    }

    return this.mapper.toLeadGuestResponse(booking.leadGuest);
  }

  /**
   * The coordinator's submission or correction of the lead guest. The
   * surname and given names written rename the lead guest. A stale
   * `expectedUpdatedAt`, a document another guest holds, or a lost race is a
   * 409; lost access is the uniform 404.
   */
  async writeLeadGuest(
    coordinatorToken: string,
    dto: GuestDto,
  ): Promise<LeadGuestResponseDto> {
    const { booking, tokenHash } = await this.findCoordinatorAccessContext(
      coordinatorToken,
      new Date(),
    );

    const expectedUpdatedAt = this.guestSlotService.assertExpectedUpdatedAt(
      booking.leadGuest,
      dto.expectedUpdatedAt,
    );

    const details = this.guestSlotService.createRegistrationDetails(dto);

    const result = await this.repository.updateLeadGuestByCoordinator(
      tokenHash,
      { firstName: dto.givenNames, lastName: dto.surname, details },
      new Date(),
      expectedUpdatedAt,
    );

    if (!result) {
      throw await this.explainFailedWrite(
        coordinatorToken,
        booking.leadGuest._id,
        details.documentKey,
      );
    }

    void this.notifier.notify({
      booking: result.booking,
      guestId: result.booking.leadGuest._id,
      outcome: result.outcome,
      writer: 'coordinator',
    });

    return this.mapper.toLeadGuestResponse(result.booking.leadGuest);
  }

  /**
   * The atomic write found nothing to update. If the coordinator still has
   * access to the registration, it changed concurrently or the document is
   * already in the booking: a 409. Otherwise access ended, which stays a
   * uniform 404.
   */
  private async explainFailedWrite(
    coordinatorToken: string,
    guestId: Types.ObjectId,
    documentKey: string | undefined,
  ): Promise<Error> {
    try {
      const { booking } = await this.findCoordinatorAccessContext(
        coordinatorToken,
        new Date(),
      );

      if (
        booking.leadGuest._id.equals(guestId) ||
        booking.guestRegistrations.some((slot) => slot._id.equals(guestId))
      ) {
        const duplicate =
          documentKey !== undefined &&
          (await this.repository.hasDuplicateDocument(
            booking._id,
            documentKey,
            guestId,
          ));

        return duplicate ? duplicateDocumentConflict() : registrationConflict();
      }
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }

    return registrationNotFound();
  }

  private findSlotOrNotFound(
    booking: BookingDocument,
    guestId: Types.ObjectId,
  ): GuestRegistration {
    const slot = booking.guestRegistrations.find((registration) =>
      registration._id.equals(guestId),
    );

    if (!slot) {
      throw registrationNotFound();
    }

    return slot;
  }

  private async findCoordinatorAccessContext(
    coordinatorToken: string,
    now: Date,
  ): Promise<CoordinatorAccessContext> {
    const tokenHash = this.accessService.hashToken(coordinatorToken);

    const booking = await this.repository.findByCoordinatorToken(
      tokenHash,
      now,
    );

    if (!booking) {
      throw registrationNotFound();
    }

    return {
      tokenHash,
      booking,
    };
  }

  /**
   * Invalid IDs use the same public response as invalid, expired, or revoked
   * access so callers cannot infer credential state.
   */
  private toObjectId(value: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value)) {
      throw registrationNotFound();
    }

    return new Types.ObjectId(value);
  }
}
