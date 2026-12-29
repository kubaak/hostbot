import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
import type { HydratedDocument, Types } from 'mongoose';
import { isValidDateOnly } from '../../common/utilities/date.utils';
import { CitizenshipCode } from './citizenship-code.enum';
import { PurposeCode } from './purpose-code.enum';
import { RegistrationAuthor } from './registration-author.enum';

export type BookingDocument = HydratedDocument<Booking>;

export enum BookingStatus {
  Open = 'open',
  Completed = 'completed',
  Cancelled = 'cancelled',
}

export enum GuestRegistrationStatus {
  Pending = 'pending',
  Submitted = 'submitted',
}

@Schema({
  _id: false,
  id: false,
})
export class CoordinatorAccess {
  @Prop({
    required: true,
    type: String,
    select: false,
  })
  tokenHash!: string;

  @Prop({
    required: true,
    type: Date,
  })
  issuedAt!: Date;

  @Prop({
    required: true,
    type: Date,
  })
  expiresAt!: Date;

  @Prop({
    type: Date,
  })
  revokedAt?: Date;
}

export const CoordinatorAccessSchema =
  SchemaFactory.createForClass(CoordinatorAccess);

/**
 * The booking's one guest link, shared by all its guests. Only a valid
 * link lets a guest add a guest registration.
 */
@Schema({
  _id: false,
  id: false,
})
export class GuestLinkAccess {
  @Prop({
    required: true,
    type: String,
    select: false,
  })
  tokenHash!: string;

  @Prop({
    required: true,
    type: Date,
  })
  issuedAt!: Date;

  @Prop({
    required: true,
    type: Date,
  })
  expiresAt!: Date;

  @Prop({
    type: Date,
  })
  revokedAt?: Date;
}

export const GuestLinkAccessSchema =
  SchemaFactory.createForClass(GuestLinkAccess);

/**
 * A registration's details apart from the name. The lead guest keeps its
 * name outside its details, since the name is known before them.
 */
@Schema({
  _id: false,
  id: false,
})
export class RegistrationDetails {
  @Prop({
    required: true,
    type: String,
    validate: {
      validator: isValidDateOnly,
      message: 'dateOfBirth must be a valid YYYY-MM-DD date',
    },
  })
  dateOfBirth!: string;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(CitizenshipCode),
  })
  citizenshipCode!: CitizenshipCode;

  /** Only set without Czech permanent residence. */
  @Prop({
    type: String,
    enum: Object.values(PurposeCode),
  })
  purposeCode?: PurposeCode;

  @Prop({
    required: true,
    trim: true,
    maxLength: 100,
  })
  documentNumber!: string;

  @Prop({
    trim: true,
    maxLength: 100,
  })
  visaNumber?: string;

  @Prop({
    required: true,
    trim: true,
    maxLength: 500,
  })
  permanentHomeAddress!: string;

  @Prop({
    required: true,
    type: Boolean,
  })
  hasPermanentResidenceInCzechRepublic!: boolean;

  /**
   * Citizenship plus normalized document number; unique within a booking.
   * Derived from the fields above by `toDocumentKey` on every write.
   */
  @Prop({
    required: true,
    type: String,
  })
  documentKey!: string;
}

export const RegistrationDetailsSchema =
  SchemaFactory.createForClass(RegistrationDetails);

@Schema({
  _id: false,
  id: false,
})
export class GuestDetails extends RegistrationDetails {
  @Prop({
    required: true,
    trim: true,
    maxLength: 100,
  })
  surname!: string;

  @Prop({
    required: true,
    trim: true,
    maxLength: 150,
  })
  givenNames!: string;
}

export const GuestDetailsSchema = SchemaFactory.createForClass(GuestDetails);

/**
 * An extra guest's registration. It exists only once submitted: there are
 * no pending extra guests, only fewer registrations than the guest count
 * allows. See ADR 0004.
 */
@Schema({
  id: false,
})
export class GuestRegistration {
  /**
   * Mongoose creates the _id when the object is cast into a subdocument.
   */
  _id!: Types.ObjectId;

  @Prop({
    required: true,
    type: GuestDetailsSchema,
  })
  details!: GuestDetails;

  /** Whoever entered the current details; see `RegistrationAuthor`. */
  @Prop({
    required: true,
    type: String,
    enum: Object.values(RegistrationAuthor),
  })
  author!: RegistrationAuthor;

  /** When the registration was added. */
  @Prop({
    required: true,
    type: Date,
  })
  submittedAt!: Date;

  @Prop({
    required: true,
    type: Date,
  })
  updatedAt!: Date;
}

export type NewGuestRegistration = Omit<GuestRegistration, '_id'>;

export const GuestRegistrationSchema =
  SchemaFactory.createForClass(GuestRegistration);

/**
 * The booking's lead guest, the same person as the coordinator. Its name is
 * entered when the booking is created; its other details are filled in
 * later by the host or the coordinator, never through the guest link.
 * See ADR 0003.
 */
@Schema({
  id: false,
})
export class LeadGuest {
  /** Mongoose creates the _id when the object is cast into a subdocument. */
  _id!: Types.ObjectId;

  /** Given names; the same limit as a guest's. */
  @Prop({
    required: true,
    trim: true,
    maxLength: 150,
  })
  firstName!: string;

  /** Surname; the same limit as a guest's. */
  @Prop({
    required: true,
    trim: true,
    maxLength: 100,
  })
  lastName!: string;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(GuestRegistrationStatus),
    default: GuestRegistrationStatus.Pending,
  })
  status!: GuestRegistrationStatus;

  @Prop({
    type: RegistrationDetailsSchema,
  })
  details?: RegistrationDetails;

  /** Set with the details: the host or the coordinator, never the guest. */
  @Prop({
    type: String,
    enum: Object.values(RegistrationAuthor),
  })
  author?: RegistrationAuthor;

  @Prop({
    type: Date,
  })
  submittedAt?: Date;

  @Prop({
    type: Date,
  })
  updatedAt?: Date;
}

export type NewLeadGuest = Omit<LeadGuest, '_id'>;

export const LeadGuestSchema = SchemaFactory.createForClass(LeadGuest);

@Schema({
  collection: 'bookings',
  timestamps: true,
  optimisticConcurrency: true,
})
export class Booking {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    required: true,
  })
  hostId!: Types.ObjectId;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    required: true,
  })
  accommodationId!: Types.ObjectId;

  /**
   * Snapshot values. Later accommodation edits do not change the booking.
   */
  @Prop({
    required: true,
    trim: true,
    maxLength: 200,
  })
  accommodationName!: string;

  @Prop({
    required: true,
    type: String,
  })
  accommodationTimeZone!: string;

  @Prop({
    trim: true,
    maxLength: 100,
  })
  externalReference?: string;

  @Prop({
    required: true,
    type: LeadGuestSchema,
  })
  leadGuest!: LeadGuest;

  @Prop({
    required: true,
    type: String,
    validate: {
      validator: isValidDateOnly,
      message: 'checkIn must be a valid YYYY-MM-DD date',
    },
  })
  checkIn!: string;

  @Prop({
    required: true,
    type: String,
    validate: {
      validator: isValidDateOnly,
      message: 'checkOut must be a valid YYYY-MM-DD date',
    },
  })
  checkOut!: string;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(BookingStatus),
    default: BookingStatus.Open,
  })
  status!: BookingStatus;

  @Prop({
    required: true,
    type: CoordinatorAccessSchema,
  })
  coordinatorAccess!: CoordinatorAccess;

  /** Absent until the host or the coordinator generates the guest link. */
  @Prop({
    type: GuestLinkAccessSchema,
  })
  guestLinkAccess?: GuestLinkAccess;

  /** All guests: the lead guest plus the extra guests. */
  @Prop({
    required: true,
    type: Number,
    min: 1,
    max: 50,
  })
  guestCount!: number;

  /**
   * The extra guests submitted so far, in the order they were added; the
   * lead guest is not among them. At most `guestCount - 1`.
   */
  @Prop({
    required: true,
    type: [GuestRegistrationSchema],
    default: [],
  })
  guestRegistrations!: GuestRegistration[];

  createdAt!: Date;
  updatedAt!: Date;
}

export const BookingSchema = SchemaFactory.createForClass(Booking);

BookingSchema.pre('validate', function () {
  if (
    isValidDateOnly(this.checkIn) &&
    isValidDateOnly(this.checkOut) &&
    this.checkOut <= this.checkIn
  ) {
    this.invalidate('checkOut', 'checkOut must be after checkIn');
  }

  // The lead guest plus the extra guests added so far.
  if (this.guestRegistrations.length + 1 > this.guestCount) {
    this.invalidate(
      'guestCount',
      'guestCount must be at least the number of guest registrations plus the lead guest',
    );
  }
});

BookingSchema.index({
  hostId: 1,
  accommodationId: 1,
  checkIn: 1,
});

BookingSchema.index({
  hostId: 1,
  status: 1,
  checkOut: 1,
});

BookingSchema.index(
  {
    'coordinatorAccess.tokenHash': 1,
  },
  {
    unique: true,
  },
);

BookingSchema.index(
  {
    'guestLinkAccess.tokenHash': 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      'guestLinkAccess.tokenHash': {
        $type: 'string',
      },
    },
  },
);
