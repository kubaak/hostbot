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
 * link lets a guest submit a pending guest registration.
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

@Schema({
  _id: false,
  id: false,
})
export class GuestDetails {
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
   * Derived from the fields above by `toDocumentKey` on every write. Absent
   * on details saved before the key existed.
   */
  @Prop({
    type: String,
  })
  documentKey?: string;
}

export const GuestDetailsSchema = SchemaFactory.createForClass(GuestDetails);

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
    type: String,
    enum: Object.values(GuestRegistrationStatus),
    default: GuestRegistrationStatus.Pending,
  })
  status!: GuestRegistrationStatus;

  @Prop({
    type: GuestDetailsSchema,
  })
  details?: GuestDetails;

  /** Set with the details; see `RegistrationAuthor`. */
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

export type NewGuestRegistration = Omit<GuestRegistration, '_id'>;

export const GuestRegistrationSchema =
  SchemaFactory.createForClass(GuestRegistration);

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

  @Prop({
    required: true,
    type: Number,
    min: 1,
    max: 50,
  })
  guestCount!: number;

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

  if (this.guestCount !== this.guestRegistrations.length) {
    this.invalidate(
      'guestCount',
      'guestCount must equal the number of guest registrations',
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
