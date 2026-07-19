import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Booking,
  BookingStatus,
  GuestRegistrationStatus,
} from './schemas/booking.schema';
import type {
  BookingDocument,
  GuestDetails,
  GuestRegistration,
  NewGuestRegistration,
} from './schemas/booking.schema';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdateBookingDto } from './dto/update-booking.dto';
import {
  BookingDetailResponseDto,
  BookingResponseDto,
  CreateBookingResponseDto,
} from './dto/booking-response.dto';
import {
  CoordinatorBookingResponseDto,
  CoordinatorGuestSlotResponseDto,
  RegenerateCoordinatorTokenResponseDto,
  RegenerateGuestTokenResponseDto,
} from './dto/coordinator.dto';
import {
  GuestDetailsResponseDto,
  GuestRegistrationResponseDto,
  PublicGuestRegistrationResponseDto,
} from './dto/guest-response.dto';
import { GuestDto } from './dto/guest.dto';
import { getAccessExpiration } from '../common/utilities/date.utils';
import {
  generateSecureToken,
  hashToken,
} from '../common/utilities/token.utils';
import { AccommodationsService } from '../accommodations/accommodations.service';

@Injectable()
export class BookingsService {
  constructor(
    @InjectModel(Booking.name)
    private readonly bookingModel: Model<Booking>,
    private readonly accommodationsService: AccommodationsService,
  ) {}

  /**
   * Create a booking with empty guest registration slots.
   *
   * Guest links are generated later by either the host or coordinator.
   */
  async createBooking(
    hostId: string,
    accommodationId: string,
    dto: CreateBookingDto,
  ): Promise<CreateBookingResponseDto> {
    const hostObjectId = this.toObjectId(hostId, 'hostId');
    const accommodationObjectId = this.toObjectId(
      accommodationId,
      'accommodationId',
    );

    const accommodation = await this.accommodationsService.findOne(
      hostId,
      accommodationId,
    );

    const issuedAt = new Date();
    const expiresAt = getAccessExpiration(dto.checkIn, accommodation.timeZone);

    const rawCoordinatorToken = generateSecureToken();

    const guestRegistrations = Array.from(
      { length: dto.guestCount },
      (): NewGuestRegistration => ({
        status: GuestRegistrationStatus.Pending,
      }),
    );

    const booking = new this.bookingModel({
      hostId: hostObjectId,
      accommodationId: accommodationObjectId,
      accommodationName: accommodation.name,
      accommodationTimeZone: accommodation.timeZone,
      externalReference: dto.externalReference,
      checkIn: dto.checkIn,
      checkOut: dto.checkOut,
      status: BookingStatus.Open,
      guestCount: dto.guestCount,
      coordinatorAccess: {
        tokenHash: hashToken(rawCoordinatorToken),
        issuedAt,
        expiresAt,
      },
      guestRegistrations,
    });

    await booking.save();

    return Object.assign(new CreateBookingResponseDto(), {
      id: booking._id.toString(),
      accommodationId: booking.accommodationId.toString(),
      accommodationName: booking.accommodationName,
      externalReference: booking.externalReference,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
      guestCount: booking.guestCount,
      coordinatorToken: rawCoordinatorToken,
      createdAt: booking.createdAt.toISOString(),
    });
  }

  async getBookingById(
    hostId: string,
    bookingId: string,
  ): Promise<BookingDetailResponseDto> {
    const booking = await this.findHostBooking(hostId, bookingId);

    return this.mapBookingDetail(booking);
  }

  async listBookings(
    hostId: string,
    filters?: {
      accommodationId?: string;
      status?: BookingStatus;
    },
  ): Promise<BookingResponseDto[]> {
    const hostObjectId = this.toObjectId(hostId, 'hostId');

    const query: Record<string, unknown> = {
      hostId: hostObjectId,
    };

    if (filters?.accommodationId) {
      query.accommodationId = this.toObjectId(
        filters.accommodationId,
        'accommodationId',
      );
    }

    if (filters?.status) {
      query.status = filters.status;
    }

    const bookings = await this.bookingModel
      .find(query)
      .sort({
        createdAt: -1,
      })
      .exec();

    return bookings.map((booking) =>
      Object.assign(new BookingResponseDto(), {
        id: booking._id.toString(),
        hostId: booking.hostId.toString(),
        accommodationId: booking.accommodationId.toString(),
        accommodationName: booking.accommodationName,
        externalReference: booking.externalReference,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        status: booking.status,
        guestCount: booking.guestCount,
        createdAt: booking.createdAt.toISOString(),
      }),
    );
  }

  /**
   * Update booking properties and guest registration slots.
   *
   * DTO decorators validate dates. No duplicate date validation is performed
   * inside the service.
   */
  async updateBooking(
    hostId: string,
    bookingId: string,
    dto: UpdateBookingDto,
  ): Promise<BookingDetailResponseDto> {
    const booking = await this.findHostBooking(
      hostId,
      bookingId,
      BookingStatus.Open,
    );

    if (dto.checkIn !== undefined && dto.checkIn !== booking.checkIn) {
      booking.checkIn = dto.checkIn;
      booking.checkOut = dto.checkOut!;

      const expiresAt = getAccessExpiration(
        dto.checkIn,
        booking.accommodationTimeZone,
      );

      booking.coordinatorAccess.expiresAt = expiresAt;

      for (const slot of booking.guestRegistrations) {
        if (slot.access) {
          slot.access.expiresAt = expiresAt;
        }
      }
    } else if (
      dto.checkOut !== undefined &&
      dto.checkOut !== booking.checkOut
    ) {
      booking.checkOut = dto.checkOut;
    }

    if (
      dto.externalReference !== undefined &&
      dto.externalReference !== booking.externalReference
    ) {
      booking.externalReference = dto.externalReference;
    }

    this.applyGuestRegistrationUpdate(booking, dto);

    if (!booking.isModified()) {
      throw new BadRequestException(
        'The update does not contain any changed booking fields',
      );
    }

    await this.saveBooking(booking);

    return this.mapBookingDetail(booking);
  }

  /**
   * Host can view any guest registration.
   */
  async getGuestRegistrationByHost(
    hostId: string,
    bookingId: string,
    guestId: string,
  ): Promise<GuestRegistrationResponseDto> {
    const booking = await this.findHostBooking(hostId, bookingId);
    const slot = this.findGuestSlot(booking, guestId);

    return this.mapSlotToResponse(slot);
  }

  /**
   * Host can submit or edit any guest registration.
   */
  async updateGuestRegistrationByHost(
    hostId: string,
    bookingId: string,
    guestId: string,
    dto: GuestDto,
  ): Promise<GuestRegistrationResponseDto> {
    const booking = await this.findHostBooking(hostId, bookingId);
    const slot = this.findGuestSlot(booking, guestId);
    const now = new Date();

    slot.details = this.createGuestDetails(dto);
    slot.updatedAt = now;

    if (slot.status === GuestRegistrationStatus.Pending) {
      slot.status = GuestRegistrationStatus.Submitted;
      slot.submittedAt = now;
    }

    await this.saveBooking(booking);

    return this.mapSlotToResponse(slot);
  }

  /**
   * Host generates or replaces one guest token.
   */
  async generateGuestTokenByHost(
    hostId: string,
    bookingId: string,
    guestId: string,
  ): Promise<RegenerateGuestTokenResponseDto> {
    const booking = await this.findHostBooking(
      hostId,
      bookingId,
      BookingStatus.Open,
    );

    const now = new Date();

    if (booking.coordinatorAccess.expiresAt <= now) {
      throw new NotFoundException('Booking not found');
    }

    const slot = this.findGuestSlot(booking, guestId);
    const rawGuestToken = generateSecureToken();

    slot.access = {
      tokenHash: hashToken(rawGuestToken),
      issuedAt: now,
      expiresAt: booking.coordinatorAccess.expiresAt,
    };

    await this.saveBooking(booking);

    return Object.assign(new RegenerateGuestTokenResponseDto(), {
      guestToken: rawGuestToken,
    });
  }

  async revokeGuestAccessByHost(
    hostId: string,
    bookingId: string,
    guestId: string,
  ): Promise<{ revoked: boolean }> {
    const booking = await this.findHostBooking(hostId, bookingId);
    const slot = this.findGuestSlot(booking, guestId);

    if (!slot.access) {
      throw new NotFoundException('Guest access not found');
    }

    slot.access.revokedAt = new Date();

    await this.saveBooking(booking);

    return {
      revoked: true,
    };
  }

  /**
   * Validate a coordinator link before exchanging it for a cookie.
   */
  async validateCoordinatorToken(coordinatorToken: string): Promise<Date> {
    const now = new Date();

    const booking = await this.bookingModel
      .findOne({
        status: BookingStatus.Open,
        'coordinatorAccess.tokenHash': hashToken(coordinatorToken),
        'coordinatorAccess.revokedAt': {
          $exists: false,
        },
        'coordinatorAccess.expiresAt': {
          $gt: now,
        },
      })
      .exec();

    if (!booking) {
      throw new NotFoundException('Registration not found');
    }

    return booking.coordinatorAccess.expiresAt;
  }

  /**
   * Validate a guest link before exchanging it for a cookie.
   */
  async validateGuestToken(guestToken: string): Promise<Date> {
    const tokenHash = hashToken(guestToken);
    const now = new Date();

    const booking = await this.bookingModel
      .findOne({
        status: BookingStatus.Open,
        guestRegistrations: {
          $elemMatch: this.createGuestAccessMatch(tokenHash, now),
        },
      })
      .select('+guestRegistrations.access.tokenHash')
      .exec();

    if (!booking) {
      throw new NotFoundException('Registration not found');
    }

    const slot = booking.guestRegistrations.find(
      (guest) => guest.access?.tokenHash === tokenHash,
    );

    if (!slot?.access) {
      throw new NotFoundException('Registration not found');
    }

    return slot.access.expiresAt;
  }

  async getBookingByCoordinatorToken(
    coordinatorToken: string,
  ): Promise<CoordinatorBookingResponseDto> {
    const tokenHash = hashToken(coordinatorToken);
    const now = new Date();

    const booking = await this.bookingModel
      .findOne({
        status: BookingStatus.Open,
        'coordinatorAccess.tokenHash': tokenHash,
        'coordinatorAccess.revokedAt': {
          $exists: false,
        },
        'coordinatorAccess.expiresAt': {
          $gt: now,
        },
      })
      .exec();

    if (!booking) {
      throw new NotFoundException('Registration not found');
    }

    const guestRegistrations = booking.guestRegistrations.map(
      (slot): CoordinatorGuestSlotResponseDto =>
        Object.assign(new CoordinatorGuestSlotResponseDto(), {
          id: slot._id.toString(),
          status: slot.status,
          hasActiveLink: this.hasActiveGuestAccess(slot, now),
        }),
    );

    return Object.assign(new CoordinatorBookingResponseDto(), {
      accommodationName: booking.accommodationName,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      guestCount: booking.guestCount,
      submittedGuestCount: booking.guestRegistrations.filter(
        (slot) => slot.status === GuestRegistrationStatus.Submitted,
      ).length,
      guestRegistrations,
    });
  }

  /**
   * Coordinator generates or replaces one guest token.
   */
  async generateGuestTokenByCoordinator(
    coordinatorToken: string,
    guestId: string,
  ): Promise<RegenerateGuestTokenResponseDto> {
    const coordinatorTokenHash = hashToken(coordinatorToken);
    const guestObjectId = this.toObjectId(guestId, 'guestId');
    const now = new Date();

    const booking = await this.bookingModel
      .findOne({
        status: BookingStatus.Open,
        'coordinatorAccess.tokenHash': coordinatorTokenHash,
        'coordinatorAccess.revokedAt': {
          $exists: false,
        },
        'coordinatorAccess.expiresAt': {
          $gt: now,
        },
        'guestRegistrations._id': guestObjectId,
      })
      .exec();

    if (!booking) {
      throw new NotFoundException('Registration not found');
    }

    const expiresAt = booking.coordinatorAccess.expiresAt;
    const rawGuestToken = generateSecureToken();

    const result = await this.bookingModel
      .updateOne(
        {
          _id: booking._id,
          status: BookingStatus.Open,
          'coordinatorAccess.tokenHash': coordinatorTokenHash,
          'coordinatorAccess.revokedAt': {
            $exists: false,
          },
          'coordinatorAccess.expiresAt': expiresAt,
          'guestRegistrations._id': guestObjectId,
        },
        {
          $set: {
            'guestRegistrations.$[guest].access': {
              tokenHash: hashToken(rawGuestToken),
              issuedAt: now,
              expiresAt,
            },
          },
          $inc: {
            __v: 1,
          },
        },
        {
          runValidators: true,
          arrayFilters: [
            {
              'guest._id': guestObjectId,
            },
          ],
        },
      )
      .exec();

    if (result.matchedCount === 0) {
      throw new NotFoundException('Registration not found');
    }

    return Object.assign(new RegenerateGuestTokenResponseDto(), {
      guestToken: rawGuestToken,
    });
  }

  async revokeGuestAccessByCoordinator(
    coordinatorToken: string,
    guestId: string,
  ): Promise<{ revoked: boolean }> {
    const coordinatorTokenHash = hashToken(coordinatorToken);
    const guestObjectId = this.toObjectId(guestId, 'guestId');
    const now = new Date();

    const result = await this.bookingModel
      .updateOne(
        {
          status: BookingStatus.Open,
          'coordinatorAccess.tokenHash': coordinatorTokenHash,
          'coordinatorAccess.revokedAt': {
            $exists: false,
          },
          'coordinatorAccess.expiresAt': {
            $gt: now,
          },
          guestRegistrations: {
            $elemMatch: {
              _id: guestObjectId,
              'access.tokenHash': {
                $exists: true,
              },
            },
          },
        },
        {
          $set: {
            'guestRegistrations.$[guest].access.revokedAt': now,
          },
          $inc: {
            __v: 1,
          },
        },
        {
          runValidators: true,
          arrayFilters: [
            {
              'guest._id': guestObjectId,
              'guest.access.tokenHash': {
                $exists: true,
              },
            },
          ],
        },
      )
      .exec();

    if (result.matchedCount === 0) {
      throw new NotFoundException('Registration not found');
    }

    return {
      revoked: true,
    };
  }

  async getGuestRegistrationByToken(
    guestToken: string,
  ): Promise<PublicGuestRegistrationResponseDto> {
    const tokenHash = hashToken(guestToken);
    const now = new Date();

    const booking = await this.bookingModel
      .findOne({
        status: BookingStatus.Open,
        guestRegistrations: {
          $elemMatch: this.createGuestAccessMatch(tokenHash, now),
        },
      })
      .select('+guestRegistrations.access.tokenHash')
      .exec();

    if (!booking) {
      throw new NotFoundException('Registration not found');
    }

    const slot = booking.guestRegistrations.find(
      (guest) => guest.access?.tokenHash === tokenHash,
    );

    if (!slot) {
      throw new NotFoundException('Registration not found');
    }

    const response = Object.assign(new PublicGuestRegistrationResponseDto(), {
      accommodationName: booking.accommodationName,
      bookingCheckIn: booking.checkIn,
      bookingCheckOut: booking.checkOut,
      status: slot.status,
    });

    if (slot.details && slot.status === GuestRegistrationStatus.Submitted) {
      response.details = this.mapDetailsToResponse(slot.details);
    }

    return response;
  }

  async updateGuestRegistrationByToken(
    guestToken: string,
    dto: GuestDto,
  ): Promise<GuestRegistrationResponseDto> {
    const tokenHash = hashToken(guestToken);
    const now = new Date();

    const booking = await this.bookingModel
      .findOne({
        status: BookingStatus.Open,
        guestRegistrations: {
          $elemMatch: this.createGuestAccessMatch(tokenHash, now),
        },
      })
      .select('+guestRegistrations.access.tokenHash')
      .exec();

    if (!booking) {
      throw new NotFoundException('Registration not found');
    }

    const slot = booking.guestRegistrations.find(
      (guest) => guest.access?.tokenHash === tokenHash,
    );

    if (!slot) {
      throw new NotFoundException('Registration not found');
    }

    const slotId = slot._id;
    const updatedAt = new Date();
    const details = this.createGuestDetails(dto);

    let updatedBooking = await this.bookingModel
      .findOneAndUpdate(
        {
          _id: booking._id,
          status: BookingStatus.Open,
          guestRegistrations: {
            $elemMatch: this.createGuestAccessMatch(
              tokenHash,
              updatedAt,
              slotId,
              GuestRegistrationStatus.Pending,
            ),
          },
        },
        {
          $set: {
            'guestRegistrations.$[guest].details': details,
            'guestRegistrations.$[guest].status':
              GuestRegistrationStatus.Submitted,
            'guestRegistrations.$[guest].submittedAt': updatedAt,
            'guestRegistrations.$[guest].updatedAt': updatedAt,
          },
          $inc: {
            __v: 1,
          },
        },
        {
          returnDocument: 'after',
          runValidators: true,
          arrayFilters: [
            this.createGuestArrayFilter(
              tokenHash,
              updatedAt,
              slotId,
              GuestRegistrationStatus.Pending,
            ),
          ],
        },
      )
      .exec();

    if (!updatedBooking) {
      updatedBooking = await this.bookingModel
        .findOneAndUpdate(
          {
            _id: booking._id,
            status: BookingStatus.Open,
            guestRegistrations: {
              $elemMatch: this.createGuestAccessMatch(
                tokenHash,
                updatedAt,
                slotId,
                GuestRegistrationStatus.Submitted,
              ),
            },
          },
          {
            $set: {
              'guestRegistrations.$[guest].details': details,
              'guestRegistrations.$[guest].updatedAt': updatedAt,
            },
            $inc: {
              __v: 1,
            },
          },
          {
            returnDocument: 'after',
            runValidators: true,
            arrayFilters: [
              this.createGuestArrayFilter(
                tokenHash,
                updatedAt,
                slotId,
                GuestRegistrationStatus.Submitted,
              ),
            ],
          },
        )
        .exec();
    }

    if (!updatedBooking) {
      throw new NotFoundException('Registration not found');
    }

    const updatedSlot = updatedBooking.guestRegistrations.find((guest) =>
      guest._id.equals(slotId),
    );

    if (!updatedSlot) {
      throw new NotFoundException('Registration not found');
    }

    return this.mapSlotToResponse(updatedSlot);
  }

  async regenerateCoordinatorToken(
    hostId: string,
    bookingId: string,
  ): Promise<RegenerateCoordinatorTokenResponseDto> {
    const hostObjectId = this.toObjectId(hostId, 'hostId');
    const bookingObjectId = this.toObjectId(bookingId, 'bookingId');
    const now = new Date();
    const rawCoordinatorToken = generateSecureToken();

    const updatedBooking = await this.bookingModel
      .findOneAndUpdate(
        {
          _id: bookingObjectId,
          hostId: hostObjectId,
          status: BookingStatus.Open,
          'coordinatorAccess.expiresAt': {
            $gt: now,
          },
        },
        {
          $set: {
            'coordinatorAccess.tokenHash': hashToken(rawCoordinatorToken),
            'coordinatorAccess.issuedAt': now,
          },
          $unset: {
            'coordinatorAccess.revokedAt': 1,
          },
          $inc: {
            __v: 1,
          },
        },
        {
          returnDocument: 'after',
          runValidators: true,
        },
      )
      .exec();

    if (!updatedBooking) {
      throw new NotFoundException('Booking not found');
    }

    return Object.assign(new RegenerateCoordinatorTokenResponseDto(), {
      coordinatorToken: rawCoordinatorToken,
    });
  }

  async revokeCoordinatorAccess(
    hostId: string,
    bookingId: string,
  ): Promise<{ revoked: boolean }> {
    const hostObjectId = this.toObjectId(hostId, 'hostId');
    const bookingObjectId = this.toObjectId(bookingId, 'bookingId');

    const result = await this.bookingModel
      .updateOne(
        {
          _id: bookingObjectId,
          hostId: hostObjectId,
        },
        {
          $set: {
            'coordinatorAccess.revokedAt': new Date(),
          },
          $inc: {
            __v: 1,
          },
        },
      )
      .exec();

    if (result.matchedCount === 0) {
      throw new NotFoundException('Booking not found');
    }

    return {
      revoked: true,
    };
  }

  private applyGuestRegistrationUpdate(
    booking: BookingDocument,
    dto: UpdateBookingDto,
  ): void {
    const currentCount = booking.guestRegistrations.length;

    if (dto.guestRegistrationIds !== undefined) {
      if (dto.guestCount === undefined) {
        throw new BadRequestException(
          'guestCount is required with guestRegistrationIds',
        );
      }

      if (dto.guestCount !== dto.guestRegistrationIds.length) {
        throw new BadRequestException(
          'guestCount must equal guestRegistrationIds length',
        );
      }

      const existingIds = new Set(
        booking.guestRegistrations.map((slot) => slot._id.toString()),
      );

      const containsUnknownId = dto.guestRegistrationIds.some(
        (id) => !existingIds.has(id),
      );

      if (containsUnknownId) {
        throw new BadRequestException(
          'One or more guest registration IDs do not belong to this booking',
        );
      }

      const desiredIds = new Set(dto.guestRegistrationIds);

      const remainingSlots = booking.guestRegistrations.filter((slot) =>
        desiredIds.has(slot._id.toString()),
      );

      if (remainingSlots.length !== currentCount) {
        booking.set('guestRegistrations', remainingSlots);
        booking.guestCount = remainingSlots.length;
      }

      return;
    }

    if (dto.guestCount === undefined) {
      return;
    }

    if (dto.guestCount < currentCount) {
      throw new BadRequestException(
        'guestRegistrationIds are required when reducing guestCount',
      );
    }

    if (dto.guestCount === currentCount) {
      return;
    }

    const newSlots = Array.from(
      {
        length: dto.guestCount - currentCount,
      },
      (): NewGuestRegistration => ({
        status: GuestRegistrationStatus.Pending,
      }),
    );

    booking.set('guestRegistrations', [
      ...booking.guestRegistrations,
      ...newSlots,
    ]);

    booking.guestCount = dto.guestCount;
  }

  private async findHostBooking(
    hostId: string,
    bookingId: string,
    status?: BookingStatus,
  ): Promise<BookingDocument> {
    const query: Record<string, unknown> = {
      _id: this.toObjectId(bookingId, 'bookingId'),
      hostId: this.toObjectId(hostId, 'hostId'),
    };

    if (status) {
      query.status = status;
    }

    const booking = await this.bookingModel.findOne(query).exec();

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    return booking;
  }

  private findGuestSlot(
    booking: BookingDocument,
    guestId: string,
  ): GuestRegistration {
    const guestObjectId = this.toObjectId(guestId, 'guestId');

    const slot = booking.guestRegistrations.find((guest) =>
      guest._id.equals(guestObjectId),
    );

    if (!slot) {
      throw new NotFoundException('Guest registration not found');
    }

    return slot;
  }

  private async saveBooking(booking: BookingDocument): Promise<void> {
    try {
      await booking.save();
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'VersionError') {
        throw new ConflictException(
          'Booking was modified by another request. Reload it and try again.',
        );
      }

      throw error;
    }
  }

  private createGuestAccessMatch(
    tokenHash: string,
    now: Date,
    guestId?: Types.ObjectId,
    status?: GuestRegistrationStatus,
  ): Record<string, unknown> {
    const match: Record<string, unknown> = {
      'access.tokenHash': tokenHash,
      'access.revokedAt': {
        $exists: false,
      },
      'access.expiresAt': {
        $gt: now,
      },
    };

    if (guestId) {
      match._id = guestId;
    }

    if (status) {
      match.status = status;
    }

    return match;
  }

  private createGuestArrayFilter(
    tokenHash: string,
    now: Date,
    guestId: Types.ObjectId,
    status: GuestRegistrationStatus,
  ): Record<string, unknown> {
    return {
      'guest._id': guestId,
      'guest.status': status,
      'guest.access.tokenHash': tokenHash,
      'guest.access.revokedAt': {
        $exists: false,
      },
      'guest.access.expiresAt': {
        $gt: now,
      },
    };
  }

  private hasActiveGuestAccess(slot: GuestRegistration, now: Date): boolean {
    return (
      slot.access !== undefined &&
      slot.access.revokedAt === undefined &&
      slot.access.expiresAt > now
    );
  }

  private createGuestDetails(dto: GuestDto): GuestDetails {
    return {
      surname: dto.surname,
      givenNames: dto.givenNames,
      dateOfBirth: dto.dateOfBirth,
      citizenshipCode: dto.citizenshipCode,
      purposeCode: dto.purposeCode,
      documentNumber: dto.documentNumber,
      permanentHomeAddress: dto.permanentHomeAddress,
      hasPermanentResidenceInCzechRepublic:
        dto.hasPermanentResidenceInCzechRepublic,
      isBusinessStay: dto.isBusinessStay,
      ...(dto.visaNumber
        ? {
            visaNumber: dto.visaNumber,
          }
        : {}),
    };
  }

  private mapBookingDetail(booking: BookingDocument): BookingDetailResponseDto {
    return Object.assign(new BookingDetailResponseDto(), {
      id: booking._id.toString(),
      hostId: booking.hostId.toString(),
      accommodationId: booking.accommodationId.toString(),
      accommodationName: booking.accommodationName,
      externalReference: booking.externalReference,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
      guestCount: booking.guestCount,
      submittedGuestCount: booking.guestRegistrations.filter(
        (guest) => guest.status === GuestRegistrationStatus.Submitted,
      ).length,
      guestRegistrations: booking.guestRegistrations.map((slot) =>
        this.mapSlotToResponse(slot),
      ),
      createdAt: booking.createdAt.toISOString(),
    });
  }

  private mapDetailsToResponse(details: GuestDetails): GuestDetailsResponseDto {
    return Object.assign(new GuestDetailsResponseDto(), {
      surname: details.surname,
      givenNames: details.givenNames,
      dateOfBirth: details.dateOfBirth,
      citizenshipCode: details.citizenshipCode,
      purposeCode: details.purposeCode,
      documentNumber: details.documentNumber,
      visaNumber: details.visaNumber,
      permanentHomeAddress: details.permanentHomeAddress,
      hasPermanentResidenceInCzechRepublic:
        details.hasPermanentResidenceInCzechRepublic,
      isBusinessStay: details.isBusinessStay,
    });
  }

  private mapSlotToResponse(
    slot: GuestRegistration,
  ): GuestRegistrationResponseDto {
    const response = Object.assign(new GuestRegistrationResponseDto(), {
      id: slot._id.toString(),
      status: slot.status,
    });

    if (slot.details) {
      response.details = this.mapDetailsToResponse(slot.details);
    }

    if (slot.submittedAt) {
      response.submittedAt = slot.submittedAt.toISOString();
    }

    if (slot.updatedAt) {
      response.updatedAt = slot.updatedAt.toISOString();
    }

    return response;
  }

  private toObjectId(value: string, fieldName: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value)) {
      throw new BadRequestException(`Invalid ${fieldName} format`);
    }

    return new Types.ObjectId(value);
  }
}
