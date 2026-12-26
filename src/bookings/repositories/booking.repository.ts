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
import { RegistrationAuthor } from '../schemas/registration-author.enum';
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

/** Authors whose details the coordinator may see; see ADR 0001. */
const COORDINATOR_VISIBLE_AUTHORS = [
  RegistrationAuthor.Coordinator,
  RegistrationAuthor.Host,
];

/** One conditional guest registration write: who may write, and what. */
interface GuestRegistrationWrite {
  bookingFilter: QueryFilter<Booking>;
  slotMatch: GuestAccessMatch | CoordinatorSlotMatch;
  arrayFilter: GuestArrayFilter | CoordinatorArrayFilter;
  details: GuestDetails;
  author: RegistrationAuthor;
  now: Date;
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

/** A coordinator write's slot conditions; `author` limits it to details the coordinator may see. */
interface CoordinatorSlotMatch {
  _id: Types.ObjectId;
  status: GuestRegistrationStatus;
  updatedAt?: Date | { $exists: false };
  author?: { $in: RegistrationAuthor[] };
}

interface CoordinatorArrayFilter {
  'guest._id': Types.ObjectId;
  'guest.status': GuestRegistrationStatus;
  'guest.updatedAt'?: Date | { $exists: false };
  'guest.author'?: { $in: RegistrationAuthor[] };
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
   * Guest status, author, last save time and access metadata remain
   * available, but guest PII is explicitly excluded. Details the coordinator
   * may see are read one registration at a time through
   * `findGuestRegistrationForCoordinator`.
   */
  async findByCoordinatorToken(
    tokenHash: string,
    now: Date,
  ): Promise<BookingDocument | null> {
    return this.bookingModel
      .findOne(this.createCoordinatorAccessFilter(tokenHash, now))
      .select({
        'guestRegistrations.details': 0,
        'guestRegistrations.submittedAt': 0,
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
    return this.writeGuestRegistration((currentStatus) => ({
      bookingFilter: {
        _id: bookingId,
        status: BookingStatus.Open,
      },
      slotMatch: this.createGuestAccessMatch(
        tokenHash,
        now,
        guestId,
        currentStatus,
        expectedUpdatedAt,
      ),
      arrayFilter: this.createGuestArrayFilter(
        tokenHash,
        now,
        guestId,
        currentStatus,
        expectedUpdatedAt,
      ),
      details,
      author: RegistrationAuthor.Guest,
      now,
    }));
  }

  /**
   * Finds one guest registration for an active coordinator, with its
   * details, but only when the coordinator may see them: pending, or
   * written by the coordinator or the host. A guest-written registration,
   * including a submitted one without an author, never matches, so
   * its details never leave the database on this path.
   */
  async findGuestRegistrationForCoordinator(
    coordinatorTokenHash: string,
    guestId: Types.ObjectId,
    now: Date,
  ): Promise<BookingDocument | null> {
    return this.bookingModel
      .findOne({
        ...this.createCoordinatorAccessFilter(coordinatorTokenHash, now),
        guestRegistrations: {
          $elemMatch: {
            _id: guestId,
            $or: [
              { status: GuestRegistrationStatus.Pending },
              { author: { $in: COORDINATOR_VISIBLE_AUTHORS } },
            ],
          },
        },
      })
      .select({
        accommodationName: 1,
        checkIn: 1,
        checkOut: 1,
        status: 1,
        'guestRegistrations.$': 1,
      })
      .exec();
  }

  /**
   * A coordinator's submission or correction of one guest registration.
   *
   * Every coordinator access condition is repeated during the atomic write.
   * A submitted registration that is guest-written (or has no author) only
   * matches with `replaceGuestDetails`, which discards the guest's details
   * without the coordinator having seen them.
   */
  async updateGuestRegistrationByCoordinator(
    coordinatorTokenHash: string,
    guestId: Types.ObjectId,
    details: GuestDetails,
    now: Date,
    expectedUpdatedAt: Date | null | undefined,
    replaceGuestDetails: boolean,
  ): Promise<GuestRegistrationWriteResult | null> {
    const updatedAt = this.createUpdatedAtMatch(expectedUpdatedAt);

    return this.writeGuestRegistration((currentStatus) => {
      const mayOverwrite =
        currentStatus === GuestRegistrationStatus.Pending ||
        replaceGuestDetails;

      const slotMatch: CoordinatorSlotMatch = {
        _id: guestId,
        status: currentStatus,
      };
      const arrayFilter: CoordinatorArrayFilter = {
        'guest._id': guestId,
        'guest.status': currentStatus,
      };

      if (updatedAt !== undefined) {
        slotMatch.updatedAt = updatedAt;
        arrayFilter['guest.updatedAt'] = updatedAt;
      }

      if (!mayOverwrite) {
        slotMatch.author = { $in: COORDINATOR_VISIBLE_AUTHORS };
        arrayFilter['guest.author'] = { $in: COORDINATOR_VISIBLE_AUTHORS };
      }

      return {
        bookingFilter: this.createCoordinatorAccessFilter(
          coordinatorTokenHash,
          now,
        ),
        slotMatch,
        arrayFilter,
        details,
        author: RegistrationAuthor.Coordinator,
        now,
      };
    });
  }

  /**
   * Tries the write as a submission of a pending registration, then as a
   * correction of a submitted one. The outcome says which conditional update
   * matched, so it is a submission at most once even under concurrent saves.
   */
  private async writeGuestRegistration(
    buildWrite: (
      currentStatus: GuestRegistrationStatus,
    ) => GuestRegistrationWrite,
  ): Promise<GuestRegistrationWriteResult | null> {
    const submittedBooking = await this.tryWriteGuestRegistration(
      GuestRegistrationStatus.Pending,
      buildWrite(GuestRegistrationStatus.Pending),
    );

    if (submittedBooking) {
      return { booking: submittedBooking, outcome: 'submission' };
    }

    const correctedBooking = await this.tryWriteGuestRegistration(
      GuestRegistrationStatus.Submitted,
      buildWrite(GuestRegistrationStatus.Submitted),
    );

    return correctedBooking
      ? { booking: correctedBooking, outcome: 'correction' }
      : null;
  }

  private async tryWriteGuestRegistration(
    currentStatus: GuestRegistrationStatus,
    write: GuestRegistrationWrite,
  ): Promise<BookingDocument | null> {
    const setValues: Record<string, unknown> = {
      'guestRegistrations.$[guest].details': write.details,
      'guestRegistrations.$[guest].author': write.author,
      'guestRegistrations.$[guest].updatedAt': write.now,
    };

    if (currentStatus === GuestRegistrationStatus.Pending) {
      setValues['guestRegistrations.$[guest].status'] =
        GuestRegistrationStatus.Submitted;

      setValues['guestRegistrations.$[guest].submittedAt'] = write.now;
    }

    return this.bookingModel
      .findOneAndUpdate(
        {
          ...write.bookingFilter,
          guestRegistrations: {
            $elemMatch: write.slotMatch,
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
          arrayFilters: [write.arrayFilter],
        },
      )
      .select(
        'hostId accommodationName checkIn checkOut status guestRegistrations',
      )
      .exec();
  }

  private createCoordinatorAccessFilter(
    coordinatorTokenHash: string,
    now: Date,
  ): QueryFilter<Booking> {
    return {
      status: BookingStatus.Open,
      'coordinatorAccess.tokenHash': coordinatorTokenHash,
      'coordinatorAccess.revokedAt': {
        $exists: false,
      },
      'coordinatorAccess.expiresAt': {
        $gt: now,
      },
    };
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
