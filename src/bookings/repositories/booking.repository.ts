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
  GuestLinkAccess,
  NewLeadGuest,
  RegistrationDetails,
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
  leadGuest: NewLeadGuest;
  checkIn: string;
  checkOut: string;
  status: BookingStatus;
  guestCount: number;
  coordinatorAccess: CoordinatorAccess;
}

/**
 * A submission adds a guest registration (or fills the pending lead guest);
 * a correction changes an existing one.
 */
export type GuestRegistrationWriteOutcome = 'submission' | 'correction';

export interface GuestRegistrationWriteResult {
  booking: BookingDocument;
  outcome: GuestRegistrationWriteOutcome;
}

/** A coordinator's write of the lead guest: the name and the other details. */
export interface LeadGuestWrite {
  firstName: string;
  lastName: string;
  details: RegistrationDetails;
}

/**
 * What the guest registration notification reads of the booking, besides
 * the registration ids and the lead guest's id and status. Projections add
 * those, or the whole path when they need more of it: MongoDB rejects a
 * projection of both a path and one of its fields.
 */
const NOTIFICATION_FIELDS =
  'hostId accommodationName checkIn checkOut status guestCount';
const REGISTRATION_IDS = 'guestRegistrations._id';
const LEAD_GUEST_STATUS_FIELDS = 'leadGuest._id leadGuest.status';

/** The lead guest without its details. */
const LEAD_GUEST_SUMMARY_FIELDS = [
  'leadGuest._id',
  'leadGuest.firstName',
  'leadGuest.lastName',
  'leadGuest.status',
  'leadGuest.author',
  'leadGuest.updatedAt',
].join(' ');

/** Authors whose details the coordinator may see; see ADR 0001. */
const COORDINATOR_VISIBLE_AUTHORS = [
  RegistrationAuthor.Coordinator,
  RegistrationAuthor.Host,
];

/** A guest registration added through an atomic write, and the booking after it. */
export interface AddedGuestRegistration {
  booking: BookingDocument;
  guestId: Types.ObjectId;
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
        `hostId accommodationId accommodationName externalReference ${LEAD_GUEST_SUMMARY_FIELDS} checkIn checkOut status guestCount createdAt`,
      )
      .sort({
        createdAt: -1,
      })
      .exec();
  }

  /**
   * Finds an open booking authorized by an active coordinator token.
   *
   * Only guest names are included of the details: the coordinator sees who
   * registered, never the rest of guest-written details. Details the
   * coordinator may see in full are read one registration at a time through
   * `findGuestRegistrationForCoordinator`, and the lead guest's through
   * `findLeadGuestForCoordinator`. Token hashes stay out.
   */
  async findByCoordinatorToken(
    tokenHash: string,
    now: Date,
  ): Promise<BookingDocument | null> {
    return this.bookingModel
      .findOne(this.createCoordinatorAccessFilter(tokenHash, now))
      .select(
        [
          'accommodationName',
          'accommodationTimeZone',
          LEAD_GUEST_SUMMARY_FIELDS,
          'checkIn',
          'checkOut',
          'status',
          'guestCount',
          'coordinatorAccess.expiresAt',
          'coordinatorAccess.revokedAt',
          'guestLinkAccess.issuedAt',
          'guestLinkAccess.expiresAt',
          'guestLinkAccess.revokedAt',
          'guestRegistrations._id',
          'guestRegistrations.author',
          'guestRegistrations.updatedAt',
          'guestRegistrations.details.surname',
          'guestRegistrations.details.givenNames',
        ].join(' '),
      )
      .exec();
  }

  /**
   * Finds an open booking whose guest link is active, with its basics and
   * how many guests are registered: enough to show the guest page, never
   * any guest's details.
   */
  async findByGuestLinkToken(
    guestLinkTokenHash: string,
    now: Date,
  ): Promise<BookingDocument | null> {
    return this.bookingModel
      .findOne(this.createGuestLinkFilter(guestLinkTokenHash, now))
      .select(
        'accommodationName checkIn checkOut guestLinkAccess.expiresAt guestCount guestRegistrations._id',
      )
      .exec();
  }

  /**
   * A guest's submission: atomically adds a registration authored by the
   * guest. The filter repeats every guest link condition, requires a free
   * place under the guest count, and requires no registration to hold the
   * same document. Null when any of them fails.
   */
  async addGuestRegistrationByGuest(
    guestLinkTokenHash: string,
    details: GuestDetails,
    now: Date,
  ): Promise<AddedGuestRegistration | null> {
    return this.tryAddGuestRegistration(
      this.createGuestLinkFilter(guestLinkTokenHash, now),
      details,
      RegistrationAuthor.Guest,
      now,
      `${NOTIFICATION_FIELDS} ${REGISTRATION_IDS} ${LEAD_GUEST_STATUS_FIELDS}`,
    );
  }

  /**
   * A coordinator's submission: atomically adds a registration authored by
   * the coordinator, under the same conditions as a guest's, with every
   * coordinator access condition instead of the guest link's.
   */
  async addGuestRegistrationByCoordinator(
    coordinatorTokenHash: string,
    details: GuestDetails,
    now: Date,
  ): Promise<AddedGuestRegistration | null> {
    return this.tryAddGuestRegistration(
      this.createCoordinatorAccessFilter(coordinatorTokenHash, now),
      details,
      RegistrationAuthor.Coordinator,
      now,
      // The coordinator gets back the registration it just wrote.
      `${NOTIFICATION_FIELDS} guestRegistrations ${LEAD_GUEST_STATUS_FIELDS}`,
    );
  }

  /**
   * One conditional `$push` of a new registration. The place and the
   * document are checked in the same filter as access, so concurrent
   * submissions can neither exceed the guest count nor register a document
   * twice.
   */
  private async tryAddGuestRegistration(
    bookingFilter: QueryFilter<Booking>,
    details: GuestDetails,
    author: RegistrationAuthor,
    now: Date,
    projection: string,
  ): Promise<AddedGuestRegistration | null> {
    const guestId = new Types.ObjectId();

    const booking = await this.bookingModel
      .findOneAndUpdate(
        {
          ...bookingFilter,
          'guestRegistrations.details.documentKey': {
            $ne: details.documentKey,
          },
          'leadGuest.details.documentKey': { $ne: details.documentKey },
          // The lead guest plus the registrations so far leave a place.
          $expr: {
            $lt: [
              { $add: [{ $size: '$guestRegistrations' }, 1] },
              '$guestCount',
            ],
          },
        },
        {
          $push: {
            guestRegistrations: {
              _id: guestId,
              details,
              author,
              submittedAt: now,
              updatedAt: now,
            },
          },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after', runValidators: true },
      )
      .select(projection)
      .exec();

    return booking ? { booking, guestId } : null;
  }

  /**
   * Whether a registration other than `exceptGuestId`, the lead guest's
   * included, holds the document. Only used to explain a failed write, never
   * to authorize one.
   */
  async hasDuplicateDocument(
    bookingId: Types.ObjectId,
    documentKey: string,
    exceptGuestId?: Types.ObjectId,
  ): Promise<boolean> {
    const match: Record<string, unknown> = {
      'details.documentKey': documentKey,
    };
    const leadMatch: QueryFilter<Booking> = {
      'leadGuest.details.documentKey': documentKey,
    };

    if (exceptGuestId !== undefined) {
      match._id = { $ne: exceptGuestId };
      leadMatch['leadGuest._id'] = { $ne: exceptGuestId };
    }

    const found = await this.bookingModel
      .exists({
        _id: bookingId,
        $or: [{ guestRegistrations: { $elemMatch: match } }, leadMatch],
      })
      .exec();

    return found !== null;
  }

  /**
   * Atomically generates or replaces the guest link through coordinator
   * access. The exact expiration protects against a concurrent check-in
   * change; the greater-than condition prevents it after access expires.
   */
  async rotateGuestLinkByCoordinator(
    coordinatorTokenHash: string,
    expectedExpiresAt: Date,
    guestLinkAccess: GuestLinkAccess,
    now: Date,
  ): Promise<boolean> {
    const result = await this.bookingModel
      .updateOne(
        {
          ...this.createCoordinatorAccessFilter(coordinatorTokenHash, now),
          'coordinatorAccess.expiresAt': {
            $eq: expectedExpiresAt,
            $gt: now,
          },
        },
        {
          $set: { guestLinkAccess },
          $inc: { __v: 1 },
        },
        { runValidators: true },
      )
      .exec();

    return result.modifiedCount > 0;
  }

  /** Atomically revokes an active guest link through coordinator access. */
  async revokeGuestLinkByCoordinator(
    coordinatorTokenHash: string,
    now: Date,
  ): Promise<boolean> {
    const result = await this.bookingModel
      .updateOne(
        {
          ...this.createCoordinatorAccessFilter(coordinatorTokenHash, now),
          'guestLinkAccess.tokenHash': { $exists: true },
          'guestLinkAccess.revokedAt': { $exists: false },
          'guestLinkAccess.expiresAt': { $gt: now },
        },
        {
          $set: { 'guestLinkAccess.revokedAt': now },
          $inc: { __v: 1 },
        },
      )
      .exec();

    return result.modifiedCount > 0;
  }

  /**
   * Atomically releases a registration through coordinator access: removes
   * it with its details and frees its place.
   */
  async releaseGuestRegistrationByCoordinator(
    coordinatorTokenHash: string,
    guestId: Types.ObjectId,
    now: Date,
  ): Promise<boolean> {
    const result = await this.bookingModel
      .updateOne(
        {
          ...this.createCoordinatorAccessFilter(coordinatorTokenHash, now),
          'guestRegistrations._id': guestId,
        },
        {
          $pull: { guestRegistrations: { _id: guestId } },
          $inc: { __v: 1 },
        },
      )
      .exec();

    return result.modifiedCount > 0;
  }

  /**
   * Finds one guest registration for an active coordinator, with its
   * details, but only when the coordinator may see them: written by the
   * coordinator or the host. A guest-written registration never matches,
   * so its details never leave the database on this path.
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
            author: { $in: COORDINATOR_VISIBLE_AUTHORS },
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
   * A coordinator's correction of one guest registration, or with
   * `replaceGuestDetails` a replacement of guest-written details, which
   * discards them without the coordinator having seen them.
   *
   * Every coordinator access condition, the optional `expectedUpdatedAt`,
   * and the uniqueness of the document are repeated in the atomic write.
   * The author becomes the coordinator.
   */
  async correctGuestRegistrationByCoordinator(
    coordinatorTokenHash: string,
    guestId: Types.ObjectId,
    details: GuestDetails,
    now: Date,
    expectedUpdatedAt: Date | undefined,
    replaceGuestDetails: boolean,
  ): Promise<BookingDocument | null> {
    const registrationMatch: Record<string, unknown> = { _id: guestId };

    if (expectedUpdatedAt !== undefined) {
      registrationMatch.updatedAt = expectedUpdatedAt;
    }

    if (!replaceGuestDetails) {
      registrationMatch.author = { $in: COORDINATOR_VISIBLE_AUTHORS };
    }

    return this.bookingModel
      .findOneAndUpdate(
        {
          ...this.createCoordinatorAccessFilter(coordinatorTokenHash, now),
          $and: [
            { guestRegistrations: { $elemMatch: registrationMatch } },
            {
              guestRegistrations: {
                $not: {
                  $elemMatch: {
                    _id: { $ne: guestId },
                    'details.documentKey': details.documentKey,
                  },
                },
              },
            },
          ],
          'leadGuest.details.documentKey': { $ne: details.documentKey },
        },
        {
          $set: {
            'guestRegistrations.$[guest].details': details,
            'guestRegistrations.$[guest].author':
              RegistrationAuthor.Coordinator,
            'guestRegistrations.$[guest].updatedAt': now,
          },
          $inc: { __v: 1 },
        },
        {
          returnDocument: 'after',
          runValidators: true,
          arrayFilters: [{ 'guest._id': guestId }],
        },
      )
      .select(
        `${NOTIFICATION_FIELDS} guestRegistrations ${LEAD_GUEST_STATUS_FIELDS}`,
      )
      .exec();
  }

  /**
   * The lead guest's registration for an active coordinator, with its
   * details: the lead guest is the coordinator, and guests never write it.
   */
  async findLeadGuestForCoordinator(
    coordinatorTokenHash: string,
    now: Date,
  ): Promise<BookingDocument | null> {
    return this.bookingModel
      .findOne(this.createCoordinatorAccessFilter(coordinatorTokenHash, now))
      .select('leadGuest')
      .exec();
  }

  /**
   * A coordinator's submission or correction of the lead guest: renames it
   * and writes its other details. Every coordinator access condition, the
   * optional `expectedUpdatedAt` and the uniqueness of the document among
   * the extra guests are repeated in the atomic write.
   */
  async updateLeadGuestByCoordinator(
    coordinatorTokenHash: string,
    write: LeadGuestWrite,
    now: Date,
    expectedUpdatedAt: Date | null | undefined,
  ): Promise<GuestRegistrationWriteResult | null> {
    for (const currentStatus of [
      GuestRegistrationStatus.Pending,
      GuestRegistrationStatus.Submitted,
    ]) {
      const booking = await this.tryWriteLeadGuest(
        coordinatorTokenHash,
        currentStatus,
        write,
        now,
        expectedUpdatedAt,
      );

      if (booking) {
        return {
          booking,
          outcome:
            currentStatus === GuestRegistrationStatus.Pending
              ? 'submission'
              : 'correction',
        };
      }
    }

    return null;
  }

  /** One conditional write of the lead guest, from `currentStatus`. */
  private async tryWriteLeadGuest(
    coordinatorTokenHash: string,
    currentStatus: GuestRegistrationStatus,
    write: LeadGuestWrite,
    now: Date,
    expectedUpdatedAt: Date | null | undefined,
  ): Promise<BookingDocument | null> {
    const filter: QueryFilter<Booking> = {
      ...this.createCoordinatorAccessFilter(coordinatorTokenHash, now),
      'leadGuest.status': currentStatus,
      'guestRegistrations.details.documentKey': {
        $ne: write.details.documentKey,
      },
    };

    const updatedAt = this.createUpdatedAtMatch(expectedUpdatedAt);

    if (updatedAt !== undefined) {
      filter['leadGuest.updatedAt'] = updatedAt;
    }

    const setValues: Record<string, unknown> = {
      'leadGuest.firstName': write.firstName,
      'leadGuest.lastName': write.lastName,
      'leadGuest.details': write.details,
      'leadGuest.author': RegistrationAuthor.Coordinator,
      'leadGuest.updatedAt': now,
    };

    if (currentStatus === GuestRegistrationStatus.Pending) {
      setValues['leadGuest.status'] = GuestRegistrationStatus.Submitted;
      setValues['leadGuest.submittedAt'] = now;
    }

    return this.bookingModel
      .findOneAndUpdate(
        filter,
        { $set: setValues, $inc: { __v: 1 } },
        { returnDocument: 'after', runValidators: true },
      )
      .select(`${NOTIFICATION_FIELDS} ${REGISTRATION_IDS} leadGuest`)
      .exec();
  }

  private createGuestLinkFilter(
    guestLinkTokenHash: string,
    now: Date,
  ): QueryFilter<Booking> {
    return {
      status: BookingStatus.Open,
      'guestLinkAccess.tokenHash': guestLinkTokenHash,
      'guestLinkAccess.revokedAt': {
        $exists: false,
      },
      'guestLinkAccess.expiresAt': {
        $gt: now,
      },
    };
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

  /**
   * Optional write precondition on the lead guest's last save time. `null`
   * means the draft was based on a lead guest that was never saved.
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
