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
import {
  documentHolderCondition,
  toDocumentKey,
} from '../services/document-key';
import type {
  BookingDocument,
  CoordinatorAccess,
  GuestDetails,
  GuestLinkAccess,
  NewGuestRegistration,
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

/** A coordinator's write of the lead guest: the name and the other details. */
export interface LeadGuestWrite {
  firstName: string;
  lastName: string;
  details: RegistrationDetails;
}

/** What the guest registration notification reads of the lead guest. */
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

/** A slot or array-filter condition; array filters prefix each path with `guest.`. */
type SlotCondition = Record<string, unknown>;

/** One conditional guest registration write: who may write, and what. */
interface GuestRegistrationWrite {
  bookingFilter: QueryFilter<Booking>;
  /** Conditions on the written slot, as an `$elemMatch` on the booking. */
  slotMatch: SlotCondition;
  details: GuestDetails;
  author: RegistrationAuthor;
  now: Date;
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
          'guestRegistrations.status',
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
   * registration status only: enough to show the guest page and pick a
   * pending registration, never any guest's details.
   */
  async findByGuestLinkToken(
    guestLinkTokenHash: string,
    now: Date,
  ): Promise<BookingDocument | null> {
    return this.bookingModel
      .findOne(this.createGuestLinkFilter(guestLinkTokenHash, now))
      .select(
        'accommodationName checkIn checkOut guestLinkAccess.expiresAt guestRegistrations._id guestRegistrations.status',
      )
      .exec();
  }

  /**
   * A guest's submission: atomically fills one pending registration. The
   * filter repeats every guest link condition, requires the slot to still
   * be pending, and requires no other registration to hold the same
   * document. Null when any of them fails.
   */
  async submitGuestRegistration(
    guestLinkTokenHash: string,
    guestId: Types.ObjectId,
    details: GuestDetails,
    now: Date,
  ): Promise<GuestRegistrationWriteResult | null> {
    const booking = await this.tryWriteGuestRegistration(
      GuestRegistrationStatus.Pending,
      {
        bookingFilter: this.createGuestLinkFilter(guestLinkTokenHash, now),
        slotMatch: {
          _id: guestId,
          status: GuestRegistrationStatus.Pending,
        },
        details,
        author: RegistrationAuthor.Guest,
        now,
      },
      guestId,
    );

    return booking ? { booking, outcome: 'submission' } : null;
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
    const match: SlotCondition = documentHolderCondition(documentKey);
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
   * Atomically returns a submitted registration to pending through
   * coordinator access, removing its details, author and save times.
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
          guestRegistrations: {
            $elemMatch: {
              _id: guestId,
              status: GuestRegistrationStatus.Submitted,
            },
          },
        },
        {
          $set: {
            'guestRegistrations.$[guest].status':
              GuestRegistrationStatus.Pending,
          },
          $unset: {
            'guestRegistrations.$[guest].details': '',
            'guestRegistrations.$[guest].author': '',
            'guestRegistrations.$[guest].submittedAt': '',
            'guestRegistrations.$[guest].updatedAt': '',
          },
          $inc: { __v: 1 },
        },
        {
          arrayFilters: [
            {
              'guest._id': guestId,
              'guest.status': GuestRegistrationStatus.Submitted,
            },
          ],
        },
      )
      .exec();

    return result.modifiedCount > 0;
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

    return this.writeGuestRegistration(guestId, (currentStatus) => {
      const mayOverwrite =
        currentStatus === GuestRegistrationStatus.Pending ||
        replaceGuestDetails;

      const slotMatch: SlotCondition = {
        _id: guestId,
        status: currentStatus,
      };

      if (updatedAt !== undefined) {
        slotMatch.updatedAt = updatedAt;
      }

      if (!mayOverwrite) {
        slotMatch.author = { $in: COORDINATOR_VISIBLE_AUTHORS };
      }

      return {
        bookingFilter: this.createCoordinatorAccessFilter(
          coordinatorTokenHash,
          now,
        ),
        slotMatch,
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
    guestId: Types.ObjectId,
    buildWrite: (
      currentStatus: GuestRegistrationStatus,
    ) => GuestRegistrationWrite,
  ): Promise<GuestRegistrationWriteResult | null> {
    const submittedBooking = await this.tryWriteGuestRegistration(
      GuestRegistrationStatus.Pending,
      buildWrite(GuestRegistrationStatus.Pending),
      guestId,
    );

    if (submittedBooking) {
      return { booking: submittedBooking, outcome: 'submission' };
    }

    const correctedBooking = await this.tryWriteGuestRegistration(
      GuestRegistrationStatus.Submitted,
      buildWrite(GuestRegistrationStatus.Submitted),
      guestId,
    );

    return correctedBooking
      ? { booking: correctedBooking, outcome: 'correction' }
      : null;
  }

  /**
   * One conditional write of a slot's details. Besides the caller's
   * conditions, the filter requires that no other registration of the
   * booking holds the same document, so uniqueness holds under races.
   */
  private async tryWriteGuestRegistration(
    currentStatus: GuestRegistrationStatus,
    write: GuestRegistrationWrite,
    guestId: Types.ObjectId,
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

    const arrayFilter = Object.fromEntries(
      Object.entries(write.slotMatch).map(([path, condition]) => [
        `guest.${path}`,
        condition,
      ]),
    );
    const documentKey =
      write.details.documentKey ??
      toDocumentKey(
        write.details.citizenshipCode,
        write.details.documentNumber,
      );

    return this.bookingModel
      .findOneAndUpdate(
        {
          ...write.bookingFilter,
          $and: [
            { guestRegistrations: { $elemMatch: write.slotMatch } },
            {
              guestRegistrations: {
                $not: {
                  $elemMatch: {
                    _id: { $ne: guestId },
                    ...documentHolderCondition(documentKey),
                  },
                },
              },
            },
            // Lead guest details always carry the key.
            { 'leadGuest.details.documentKey': { $ne: documentKey } },
          ],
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
          arrayFilters: [arrayFilter],
        },
      )
      .select(
        `hostId accommodationName checkIn checkOut status guestCount guestRegistrations ${LEAD_GUEST_STATUS_FIELDS}`,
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
    const documentKey =
      write.details.documentKey ??
      toDocumentKey(
        write.details.citizenshipCode,
        write.details.documentNumber,
      );

    const filter: QueryFilter<Booking> = {
      ...this.createCoordinatorAccessFilter(coordinatorTokenHash, now),
      'leadGuest.status': currentStatus,
      guestRegistrations: {
        $not: { $elemMatch: documentHolderCondition(documentKey) },
      },
    };

    const updatedAt = this.createUpdatedAtMatch(expectedUpdatedAt);

    if (updatedAt !== undefined) {
      filter['leadGuest.updatedAt'] = updatedAt;
    }

    const setValues: Record<string, unknown> = {
      'leadGuest.firstName': write.firstName,
      'leadGuest.lastName': write.lastName,
      'leadGuest.details': { ...write.details, documentKey },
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
      .select(
        'hostId accommodationName checkIn checkOut status guestCount guestRegistrations._id guestRegistrations.status leadGuest',
      )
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
