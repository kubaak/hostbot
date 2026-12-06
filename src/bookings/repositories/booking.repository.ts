import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { QueryFilter } from 'mongoose';
import {
  Booking,
  BookingStatus,
  GuestRegistrationStatus,
} from '../schemas/booking.schema';
import type {
  BookingDocument,
  CoordinatorAccess,
  GuestDetails,
  NewGuestRegistration,
} from '../schemas/booking.schema';

export interface BookingListFilters {
  accommodationId?: string;
  status?: BookingStatus;
}

export interface CreateBookingData {
  hostId: Types.ObjectId;
  accommodationId: Types.ObjectId;
  accommodationName: string;
  accommodationTimeZone: string;
  externalReference?: string;
  checkIn: string;
  checkOut: string;
  status: BookingStatus;
  guestCount: number;
  coordinatorAccess: CoordinatorAccess;
  guestRegistrations: NewGuestRegistration[];
}

/**
 * A submission moves a pending guest registration to submitted; a
 * correction changes an already submitted one.
 */
export type GuestRegistrationWriteOutcome = 'submission' | 'correction';

export interface GuestRegistrationWriteResult {
  booking: BookingDocument;
  outcome: GuestRegistrationWriteOutcome;
}

interface GuestAccessMatch {
  'access.tokenHash': string;
  'access.revokedAt': {
    $exists: false;
  };
  'access.expiresAt': {
    $gt: Date;
  };
  _id?: Types.ObjectId;
  status?: GuestRegistrationStatus;
  updatedAt?: Date | { $exists: false };
}

interface GuestArrayFilter {
  'guest._id': Types.ObjectId;
  'guest.status': GuestRegistrationStatus;
  'guest.access.tokenHash': string;
  'guest.access.revokedAt': {
    $exists: false;
  };
  'guest.access.expiresAt': {
    $gt: Date;
  };
  'guest.updatedAt'?: Date | { $exists: false };
}

@Injectable()
export class BookingRepository {
  constructor(
    @InjectModel(Booking.name)
    private readonly bookingModel: Model<Booking>,
  ) {}

  create(data: CreateBookingData): BookingDocument {
    return new this.bookingModel(data);
  }

  async save(booking: BookingDocument): Promise<void> {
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

  async findByIdForHost(
    hostId: string,
    bookingId: string,
  ): Promise<BookingDocument> {
    return this.findHostBooking(hostId, bookingId);
  }

  async findOpenByIdForHost(
    hostId: string,
    bookingId: string,
  ): Promise<BookingDocument> {
    return this.findHostBooking(hostId, bookingId, BookingStatus.Open);
  }

  async findAllForHost(
    hostId: string,
    filters?: BookingListFilters,
  ): Promise<BookingDocument[]> {
    const query: QueryFilter<Booking> = {
      hostId: this.toObjectId(hostId, 'hostId'),
    };

    if (filters?.accommodationId !== undefined) {
      query.accommodationId = this.toObjectId(
        filters.accommodationId,
        'accommodationId',
      );
    }

    if (filters?.status !== undefined) {
      query.status = filters.status;
    }

    /*
     * The booking list mapper only needs booking summary fields, so include
     * exactly those: access credentials and embedded guest PII stay out, and
     * so does any field added to the schema later.
     *
     * Don't switch to excluding `coordinatorAccess` / `guestRegistrations`:
     * Mongoose also excludes their `select: false` token hashes, and MongoDB
     * rejects a projection that excludes both a parent and its child path.
     */
    return this.bookingModel
      .find(query)
      .select(
        'hostId accommodationId accommodationName externalReference checkIn checkOut status guestCount createdAt',
      )
      .sort({
        createdAt: -1,
      })
      .exec();
  }

  /**
   * Finds an open booking authorized by an active coordinator token.
   *
   * Guest status and access metadata remain available, but guest PII is
   * explicitly excluded.
   */
  async findByCoordinatorToken(
    tokenHash: string,
    now: Date,
  ): Promise<BookingDocument | null> {
    return this.bookingModel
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
      .select({
        'guestRegistrations.details': 0,
        'guestRegistrations.submittedAt': 0,
        'guestRegistrations.updatedAt': 0,
      })
      .exec();
  }

  /**
   * Finds an open booking authorized by an active guest token.
   *
   * The positional projection returns only the matching guest slot rather
   * than every guest registration contained in the booking.
   */
  async findByGuestToken(
    tokenHash: string,
    now: Date,
  ): Promise<BookingDocument | null> {
    const guestAccessMatch = this.createGuestAccessMatch(tokenHash, now);

    return this.bookingModel
      .findOne({
        status: BookingStatus.Open,
        guestRegistrations: {
          $elemMatch: guestAccessMatch,
        },
      })
      .select('accommodationName checkIn checkOut status guestRegistrations')
      .exec();
  }

  /**
   * Atomically generates or replaces guest access through coordinator access.
   *
   * The exact expiration protects against a concurrent check-in change.
   * The greater-than condition prevents rotation after access expires.
   */
  async rotateGuestAccessByCoordinator(
    coordinatorTokenHash: string,
    guestId: Types.ObjectId,
    expectedExpiresAt: Date,
    newGuestTokenHash: string,
    now: Date,
  ): Promise<boolean> {
    const result = await this.bookingModel
      .updateOne(
        {
          status: BookingStatus.Open,
          'coordinatorAccess.tokenHash': coordinatorTokenHash,
          'coordinatorAccess.revokedAt': {
            $exists: false,
          },
          'coordinatorAccess.expiresAt': {
            $eq: expectedExpiresAt,
            $gt: now,
          },
          guestRegistrations: {
            $elemMatch: {
              _id: guestId,
            },
          },
        },
        {
          $set: {
            'guestRegistrations.$[guest].access': {
              tokenHash: newGuestTokenHash,
              issuedAt: now,
              expiresAt: expectedExpiresAt,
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
              'guest._id': guestId,
            },
          ],
        },
      )
      .exec();

    return result.modifiedCount > 0;
  }

  /**
   * Atomically revokes active guest access through active coordinator access.
   */
  async revokeGuestAccessByCoordinator(
    coordinatorTokenHash: string,
    guestId: Types.ObjectId,
    now: Date,
  ): Promise<boolean> {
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
              _id: guestId,
              'access.tokenHash': {
                $exists: true,
              },
              'access.revokedAt': {
                $exists: false,
              },
              'access.expiresAt': {
                $gt: now,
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
              'guest._id': guestId,
              'guest.access.tokenHash': {
                $exists: true,
              },
              'guest.access.revokedAt': {
                $exists: false,
              },
              'guest.access.expiresAt': {
                $gt: now,
              },
            },
          ],
        },
      )
      .exec();

    return result.modifiedCount > 0;
  }

  /**
   * Submits a pending registration or corrects an already submitted one.
   *
   * All guest-token conditions are repeated during the atomic write.
   * The outcome says which of the two conditional updates matched, so it
   * is a submission at most once even under concurrent saves.
   */
  async updateGuestRegistrationByToken(
    bookingId: Types.ObjectId,
    tokenHash: string,
    guestId: Types.ObjectId,
    details: GuestDetails,
    now: Date,
    expectedUpdatedAt?: Date | null,
  ): Promise<GuestRegistrationWriteResult | null> {
    const submittedBooking = await this.tryUpdateGuestRegistrationByToken(
      bookingId,
      tokenHash,
      guestId,
      GuestRegistrationStatus.Pending,
      details,
      now,
      expectedUpdatedAt,
    );

    if (submittedBooking) {
      return { booking: submittedBooking, outcome: 'submission' };
    }

    const correctedBooking = await this.tryUpdateGuestRegistrationByToken(
      bookingId,
      tokenHash,
      guestId,
      GuestRegistrationStatus.Submitted,
      details,
      now,
      expectedUpdatedAt,
    );

    return correctedBooking
      ? { booking: correctedBooking, outcome: 'correction' }
      : null;
  }

  private async tryUpdateGuestRegistrationByToken(
    bookingId: Types.ObjectId,
    tokenHash: string,
    guestId: Types.ObjectId,
    currentStatus: GuestRegistrationStatus,
    details: GuestDetails,
    now: Date,
    expectedUpdatedAt?: Date | null,
  ): Promise<BookingDocument | null> {
    const setValues: Record<string, unknown> = {
      'guestRegistrations.$[guest].details': details,
      'guestRegistrations.$[guest].updatedAt': now,
    };

    if (currentStatus === GuestRegistrationStatus.Pending) {
      setValues['guestRegistrations.$[guest].status'] =
        GuestRegistrationStatus.Submitted;

      setValues['guestRegistrations.$[guest].submittedAt'] = now;
    }

    return this.bookingModel
      .findOneAndUpdate(
        {
          _id: bookingId,
          status: BookingStatus.Open,
          guestRegistrations: {
            $elemMatch: this.createGuestAccessMatch(
              tokenHash,
              now,
              guestId,
              currentStatus,
              expectedUpdatedAt,
            ),
          },
        },
        {
          $set: setValues,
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
              now,
              guestId,
              currentStatus,
              expectedUpdatedAt,
            ),
          ],
        },
      )
      .select(
        'hostId accommodationName checkIn checkOut status guestRegistrations',
      )
      .exec();
  }

  private async findHostBooking(
    hostId: string,
    bookingId: string,
    status?: BookingStatus,
  ): Promise<BookingDocument> {
    const query: QueryFilter<Booking> = {
      _id: this.toObjectId(bookingId, 'bookingId'),
      hostId: this.toObjectId(hostId, 'hostId'),
    };

    if (status !== undefined) {
      query.status = status;
    }

    const booking = await this.bookingModel.findOne(query).exec();

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    return booking;
  }

  private createGuestAccessMatch(
    tokenHash: string,
    now: Date,
    guestId?: Types.ObjectId,
    status?: GuestRegistrationStatus,
    expectedUpdatedAt?: Date | null,
  ): GuestAccessMatch {
    const match: GuestAccessMatch = {
      'access.tokenHash': tokenHash,
      'access.revokedAt': {
        $exists: false,
      },
      'access.expiresAt': {
        $gt: now,
      },
    };

    if (guestId !== undefined) {
      match._id = guestId;
    }

    if (status !== undefined) {
      match.status = status;
    }

    const updatedAt = this.createUpdatedAtMatch(expectedUpdatedAt);

    if (updatedAt !== undefined) {
      match.updatedAt = updatedAt;
    }

    return match;
  }

  private createGuestArrayFilter(
    tokenHash: string,
    now: Date,
    guestId: Types.ObjectId,
    status: GuestRegistrationStatus,
    expectedUpdatedAt?: Date | null,
  ): GuestArrayFilter {
    const filter: GuestArrayFilter = {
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
    const updatedAt = this.createUpdatedAtMatch(expectedUpdatedAt);

    if (updatedAt !== undefined) {
      filter['guest.updatedAt'] = updatedAt;
    }

    return filter;
  }

  /**
   * Optional write precondition on the slot's last save time. `null` means
   * the draft was based on a slot that was never saved.
   */
  private createUpdatedAtMatch(
    expectedUpdatedAt: Date | null | undefined,
  ): Date | { $exists: false } | undefined {
    if (expectedUpdatedAt === undefined) return undefined;
    return expectedUpdatedAt ?? { $exists: false };
  }

  private toObjectId(value: string, fieldName: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value)) {
      throw new BadRequestException(`Invalid ${fieldName} format`);
    }

    return new Types.ObjectId(value);
  }
}
