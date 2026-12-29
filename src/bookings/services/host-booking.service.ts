import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { BookingStatus } from '../schemas/booking.schema';
import { AccommodationsService } from '../../accommodations/accommodations.service';
import { BookingRepository } from '../repositories/booking.repository';
import type {
  BookingListFilters,
  CreateBookingData,
} from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import { GuestSlotService } from './guest-slot.service';
import { CreateBookingDto } from '../dto/create-booking.dto';
import { UpdateBookingDto } from '../dto/update-booking.dto';
import { GuestDto, NewGuestSubmissionDto } from '../dto/guest.dto';
import {
  BookingDetailResponseDto,
  BookingResponseDto,
  CreateBookingResponseDto,
} from '../dto/booking-response.dto';
import {
  GuestLinkTokenResponseDto,
  RegenerateCoordinatorTokenResponseDto,
} from '../dto/coordinator.dto';
import { GuestRegistrationResponseDto } from '../dto/guest-response.dto';
import { LeadGuestResponseDto } from '../dto/lead-guest.dto';

/**
 * Application service for authenticated host booking operations.
 *
 * Host operations load the booking aggregate, mutate it in memory, and
 * persist it using Mongoose optimistic concurrency.
 */
@Injectable()
export class HostBookingService {
  constructor(
    private readonly repository: BookingRepository,
    private readonly mapper: BookingMapper,
    private readonly accessService: BookingAccessService,
    private readonly guestSlotService: GuestSlotService,
    private readonly accommodationsService: AccommodationsService,
  ) {}

  async createBooking(
    hostId: string,
    accommodationId: string,
    dto: CreateBookingDto,
  ): Promise<CreateBookingResponseDto> {
    const accommodation = await this.accommodationsService.findOne(
      hostId,
      accommodationId,
    );

    const now = new Date();

    const expiresAt = this.accessService.calculateAccessExpiration(
      dto.checkIn,
      accommodation.timeZone,
    );

    const { rawToken: rawCoordinatorToken, access: coordinatorAccess } =
      this.accessService.createCoordinatorAccess(now, expiresAt);

    const bookingData: CreateBookingData = {
      hostId: this.toObjectId(hostId, 'hostId'),
      accommodationId: this.toObjectId(accommodationId, 'accommodationId'),
      accommodationName: accommodation.name,
      accommodationTimeZone: accommodation.timeZone,
      leadGuest: this.guestSlotService.createLeadGuest(dto.leadGuest),
      checkIn: dto.checkIn,
      checkOut: dto.checkOut,
      status: BookingStatus.Open,
      guestCount: dto.guestCount,
      coordinatorAccess,
      ...(dto.externalReference !== undefined
        ? {
            externalReference: dto.externalReference,
          }
        : {}),
    };

    const booking = this.repository.create(bookingData);

    await this.repository.save(booking);

    return this.mapper.toCreateBookingResponse(booking, rawCoordinatorToken);
  }

  async getBookingById(
    hostId: string,
    bookingId: string,
  ): Promise<BookingDetailResponseDto> {
    const booking = await this.repository.findByIdForHost(hostId, bookingId);

    return this.mapper.toBookingDetailResponse(booking);
  }

  async listBookings(
    hostId: string,
    filters?: BookingListFilters,
  ): Promise<BookingResponseDto[]> {
    const bookings = await this.repository.findAllForHost(hostId, filters);

    return bookings.map((booking) => this.mapper.toBookingResponse(booking));
  }

  async updateBooking(
    hostId: string,
    bookingId: string,
    dto: UpdateBookingDto,
  ): Promise<BookingDetailResponseDto> {
    const booking = await this.repository.findOpenByIdForHost(
      hostId,
      bookingId,
    );

    this.applyBookingDates(booking, dto);

    if (
      dto.externalReference !== undefined &&
      dto.externalReference !== booking.externalReference
    ) {
      booking.externalReference = dto.externalReference;
    }

    // Renames the lead guest in place: its registration and details stay.
    if (dto.leadGuest !== undefined) {
      if (dto.leadGuest.firstName !== booking.leadGuest.firstName) {
        booking.leadGuest.firstName = dto.leadGuest.firstName;
      }

      if (dto.leadGuest.lastName !== booking.leadGuest.lastName) {
        booking.leadGuest.lastName = dto.leadGuest.lastName;
      }
    }

    this.guestSlotService.applyGuestCountUpdate(booking, dto.guestCount);

    if (!booking.isModified()) {
      throw new BadRequestException(
        'The update does not contain any changed booking fields',
      );
    }

    await this.repository.save(booking);

    return this.mapper.toBookingDetailResponse(booking);
  }

  async getGuestRegistration(
    hostId: string,
    bookingId: string,
    guestId: string,
  ): Promise<GuestRegistrationResponseDto> {
    const booking = await this.repository.findByIdForHost(hostId, bookingId);

    const registration = this.guestSlotService.findRegistration(
      booking,
      guestId,
    );

    return this.mapper.toGuestRegistrationResponse(registration);
  }

  /**
   * Adds a registration with the host's details, for a guest who can't use
   * the guest link. A full booking or a registered document is a 409.
   */
  async addGuestRegistration(
    hostId: string,
    bookingId: string,
    dto: NewGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    const booking = await this.repository.findOpenByIdForHost(
      hostId,
      bookingId,
    );

    const registration = this.guestSlotService.addHostGuestRegistration(
      booking,
      dto,
      new Date(),
    );

    await this.repository.save(booking);

    return this.mapper.toGuestRegistrationResponse(registration);
  }

  /** Corrects a registration; the author stays. */
  async correctGuestRegistration(
    hostId: string,
    bookingId: string,
    guestId: string,
    dto: GuestDto,
  ): Promise<GuestRegistrationResponseDto> {
    const booking = await this.repository.findOpenByIdForHost(
      hostId,
      bookingId,
    );

    const registration = this.guestSlotService.findRegistration(
      booking,
      guestId,
    );

    // Without this, a stale host draft would silently overwrite a
    // coordinator's correction made after the host loaded the page.
    this.guestSlotService.assertExpectedUpdatedAt(
      registration,
      dto.expectedUpdatedAt,
    );

    this.guestSlotService.correctHostGuestDetails(
      booking,
      registration,
      dto,
      new Date(),
    );

    await this.repository.save(booking);

    return this.mapper.toGuestRegistrationResponse(registration);
  }

  async getLeadGuest(
    hostId: string,
    bookingId: string,
  ): Promise<LeadGuestResponseDto> {
    const booking = await this.repository.findByIdForHost(hostId, bookingId);

    return this.mapper.toLeadGuestResponse(booking.leadGuest);
  }

  /**
   * Fills or corrects the lead guest's registration. The surname and given
   * names written rename the lead guest.
   */
  async updateLeadGuest(
    hostId: string,
    bookingId: string,
    dto: GuestDto,
  ): Promise<LeadGuestResponseDto> {
    const booking = await this.repository.findOpenByIdForHost(
      hostId,
      bookingId,
    );

    // Without this, a stale host draft would silently overwrite a
    // coordinator's save made after the host loaded the page.
    this.guestSlotService.assertExpectedUpdatedAt(
      booking.leadGuest,
      dto.expectedUpdatedAt,
    );

    this.guestSlotService.applyHostLeadGuestDetails(booking, dto, new Date());

    await this.repository.save(booking);

    return this.mapper.toLeadGuestResponse(booking.leadGuest);
  }

  /**
   * Generates or replaces the booking's guest link. The old link stops
   * submitting registrations; those already submitted are kept.
   */
  async generateGuestLink(
    hostId: string,
    bookingId: string,
  ): Promise<GuestLinkTokenResponseDto> {
    const booking = await this.repository.findOpenByIdForHost(
      hostId,
      bookingId,
    );

    const now = new Date();

    this.ensureAccessNotExpired(booking.coordinatorAccess.expiresAt, now);

    const { rawToken, access } = this.accessService.createGuestLinkAccess(
      now,
      booking.coordinatorAccess.expiresAt,
    );

    booking.guestLinkAccess = access;

    await this.repository.save(booking);

    return Object.assign(new GuestLinkTokenResponseDto(), {
      guestLinkToken: rawToken,
    });
  }

  async revokeGuestLink(
    hostId: string,
    bookingId: string,
  ): Promise<{ revoked: boolean }> {
    const booking = await this.repository.findByIdForHost(hostId, bookingId);

    const revoked = this.accessService.revokeGuestLinkAccess(
      booking,
      new Date(),
    );

    if (!revoked) {
      throw new NotFoundException('Guest link not found');
    }

    await this.repository.save(booking);

    return {
      revoked: true,
    };
  }

  /**
   * Releases a registration: removes it with its details and frees its
   * place for another submission.
   */
  async releaseGuestRegistration(
    hostId: string,
    bookingId: string,
    guestId: string,
  ): Promise<{ released: boolean }> {
    const booking = await this.repository.findOpenByIdForHost(
      hostId,
      bookingId,
    );

    const registration = this.guestSlotService.findRegistration(
      booking,
      guestId,
    );

    this.guestSlotService.releaseRegistration(booking, registration);

    await this.repository.save(booking);

    return { released: true };
  }

  async regenerateCoordinatorToken(
    hostId: string,
    bookingId: string,
  ): Promise<RegenerateCoordinatorTokenResponseDto> {
    const booking = await this.repository.findOpenByIdForHost(
      hostId,
      bookingId,
    );

    const now = new Date();

    this.ensureAccessNotExpired(booking.coordinatorAccess.expiresAt, now);

    const { rawToken, access } = this.accessService.createCoordinatorAccess(
      now,
      booking.coordinatorAccess.expiresAt,
    );

    /*
     * Replacing the complete access object clears revokedAt and immediately
     * invalidates all previous coordinator links and cookies.
     */
    booking.coordinatorAccess = access;

    await this.repository.save(booking);

    return Object.assign(new RegenerateCoordinatorTokenResponseDto(), {
      coordinatorToken: rawToken,
    });
  }

  async revokeCoordinatorAccess(
    hostId: string,
    bookingId: string,
  ): Promise<{ revoked: boolean }> {
    const booking = await this.repository.findByIdForHost(hostId, bookingId);

    this.accessService.revokeCoordinatorAccess(booking, new Date());

    await this.repository.save(booking);

    return {
      revoked: true,
    };
  }

  private applyBookingDates(
    booking: Awaited<ReturnType<BookingRepository['findOpenByIdForHost']>>,
    dto: UpdateBookingDto,
  ): void {
    if (
      dto.checkIn !== undefined &&
      dto.checkOut !== undefined &&
      dto.checkIn !== booking.checkIn
    ) {
      booking.checkIn = dto.checkIn;
      booking.checkOut = dto.checkOut;

      this.accessService.updateAccessExpiration(
        booking,
        dto.checkIn,
        booking.accommodationTimeZone,
      );

      return;
    }

    if (dto.checkOut !== undefined && dto.checkOut !== booking.checkOut) {
      booking.checkOut = dto.checkOut;
    }
  }

  private ensureAccessNotExpired(expiresAt: Date, now: Date): void {
    if (expiresAt <= now) {
      throw new NotFoundException('Booking not found');
    }
  }

  private toObjectId(value: string, fieldName: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value)) {
      throw new BadRequestException(`Invalid ${fieldName} format`);
    }

    return new Types.ObjectId(value);
  }
}
