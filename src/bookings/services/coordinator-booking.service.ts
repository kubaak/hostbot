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
import { RegistrationAuthor } from '../schemas/registration-author.enum';
import {
  bookingFullConflict,
  duplicateDocumentConflict,
  registrationConflict,
  registrationNotFound,
} from './registration-errors';
import { GuestRegistrationNotifier } from '../../notifications/guest-registration-notifier';
import {
  CoordinatorBookingResponseDto,
  GuestLinkTokenResponseDto,
} from '../dto/coordinator.dto';
import {
  CoordinatorGuestSubmissionDto,
  GuestDto,
  NewGuestSubmissionDto,
} from '../dto/guest.dto';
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
 * ADR 0002). It adds registrations for guests who can't use the guest
 * link, up to the guest count (ADR 0004). The lead guest is the coordinator themselves: guests never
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
   * Releases a registration: removes it with its details unseen, e.g. for a
   * guest who registered twice or made a mistake, and frees its place for
   * the guest to submit again. An unknown one is a 404 like any other miss.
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
   * may see them: written by the coordinator or the host. A guest-written
   * registration gets the uniform 404; the coordinator can only replace it,
   * which needs no read.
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

    const registration = booking?.guestRegistrations[0];

    if (!registration?._id.equals(guestObjectId)) {
      throw registrationNotFound();
    }

    return this.mapper.toGuestRegistrationResponse(registration);
  }

  /**
   * A coordinator's submission: adds a registration for a guest who can't
   * use the guest link. The repository repeats every coordinator access
   * condition, the free place and the document's uniqueness in the atomic
   * write. A full booking or a registered document is a 409; lost access is
   * the uniform 404.
   */
  async addGuestRegistration(
    coordinatorToken: string,
    dto: NewGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    const { tokenHash } = await this.findCoordinatorAccessContext(
      coordinatorToken,
      new Date(),
    );

    const details = this.guestSlotService.createGuestDetails(dto);

    const added = await this.repository.addGuestRegistrationByCoordinator(
      tokenHash,
      details,
      new Date(),
    );

    if (!added) {
      throw await this.explainFailedWrite(
        coordinatorToken,
        undefined,
        details.documentKey,
      );
    }

    // Best-effort and not awaited, like the guest's own writes.
    void this.notifier.notify({
      booking: added.booking,
      guestId: added.guestId,
      outcome: 'submission',
      writer: 'coordinator',
    });

    return this.mapper.toGuestRegistrationResponse(
      this.findRegistrationOrNotFound(added.booking, added.guestId),
    );
  }

  /**
   * A coordinator's correction of one guest registration, or, with
   * `replaceGuestDetails`, a replacement of guest-written details.
   *
   * The repository repeats all coordinator authorization conditions during
   * the atomic write. Writing over guest-written details without the replace
   * flag, a stale `expectedUpdatedAt`, or a lost race is a 409; lost access
   * is the uniform 404.
   */
  async correctGuestRegistration(
    coordinatorToken: string,
    guestId: string,
    dto: CoordinatorGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    const guestObjectId = this.toObjectId(guestId);

    const { booking, tokenHash } = await this.findCoordinatorAccessContext(
      coordinatorToken,
      new Date(),
    );

    const registration = this.findRegistrationOrNotFound(
      booking,
      guestObjectId,
    );
    const replaceGuestDetails = dto.replaceGuestDetails === true;

    if (
      registration.author === RegistrationAuthor.Guest &&
      !replaceGuestDetails
    ) {
      throw new ConflictException(
        'This registration was filled in by the guest. Its details can only be replaced.',
      );
    }

    const expectedUpdatedAt = this.guestSlotService.assertExpectedUpdatedAt(
      registration,
      dto.expectedUpdatedAt,
    );

    const details = this.guestSlotService.createGuestDetails(dto);

    const corrected =
      await this.repository.correctGuestRegistrationByCoordinator(
        tokenHash,
        guestObjectId,
        details,
        new Date(),
        // A null precondition never matches a registration that exists.
        expectedUpdatedAt ?? undefined,
        replaceGuestDetails,
      );

    if (!corrected) {
      throw await this.explainFailedWrite(
        coordinatorToken,
        guestObjectId,
        details.documentKey,
      );
    }

    void this.notifier.notify({
      booking: corrected,
      guestId: guestObjectId,
      outcome: 'correction',
      writer: 'coordinator',
    });

    return this.mapper.toGuestRegistrationResponse(
      this.findRegistrationOrNotFound(corrected, guestObjectId),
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
   * The atomic write found nothing to update. If access ended, or the
   * registration written is gone, that stays the uniform 404. Otherwise the
   * document is already in the booking, the booking is full (for an add,
   * `guestId` undefined), or the registration changed concurrently: a 409.
   */
  private async explainFailedWrite(
    coordinatorToken: string,
    guestId: Types.ObjectId | undefined,
    documentKey: string,
  ): Promise<Error> {
    let booking: BookingDocument;

    try {
      ({ booking } = await this.findCoordinatorAccessContext(
        coordinatorToken,
        new Date(),
      ));
    } catch (error) {
      if (error instanceof NotFoundException) return registrationNotFound();
      throw error;
    }

    if (
      guestId !== undefined &&
      !booking.leadGuest._id.equals(guestId) &&
      !booking.guestRegistrations.some((registration) =>
        registration._id.equals(guestId),
      )
    ) {
      return registrationNotFound();
    }

    if (
      await this.repository.hasDuplicateDocument(
        booking._id,
        documentKey,
        guestId,
      )
    ) {
      return duplicateDocumentConflict();
    }

    if (
      guestId === undefined &&
      !this.guestSlotService.hasPlaceForGuest(booking)
    ) {
      return bookingFullConflict();
    }

    return registrationConflict();
  }

  private findRegistrationOrNotFound(
    booking: BookingDocument,
    guestId: Types.ObjectId,
  ): GuestRegistration {
    const registration = booking.guestRegistrations.find((candidate) =>
      candidate._id.equals(guestId),
    );

    if (!registration) {
      throw registrationNotFound();
    }

    return registration;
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
