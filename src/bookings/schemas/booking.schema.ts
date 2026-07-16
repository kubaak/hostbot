import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type BookingDocument = HydratedDocument<Booking>;

export enum BookingStatus {
  OPEN = 'open',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

@Schema({
  _id: false,
  id: false,
})
export class PublicAccess {
  @Prop({
    required: true,
    type: String,
    select: false,
  })
  tokenHash!: string;

  /**
   * Represents when the current public token was issued.
   * This changes when the public link is regenerated.
   */
  @Prop({
    required: true,
    type: Date,
    default: Date.now,
  })
  issuedAt!: Date;

  @Prop({
    type: Date,
  })
  expiresAt?: Date;

  @Prop({
    type: Date,
  })
  revokedAt?: Date;
}

export const PublicAccessSchema = SchemaFactory.createForClass(PublicAccess);

@Schema({
  id: false,
})
export class Guest {
  /**
   * Mongoose automatically creates _id for array subdocuments.
   * Declaring it here is for TypeScript only.
   */
  _id!: Types.ObjectId;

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
    type: Date,
  })
  dateOfBirth!: Date;

  @Prop({
    required: true,
    type: String,
    trim: true,
    uppercase: true,
    match: /^[A-Z]{3}$/,
  })
  citizenshipCode!: string;

  @Prop({
    required: true,
    type: String,
    trim: true,
    match: /^\d{2}$/,
  })
  purposeCode!: string;

  @Prop({
    required: true,
    trim: true,
    maxLength: 100,
  })
  documentNumber!: string;

  @Prop({
    type: String,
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

  @Prop({
    required: true,
    type: Boolean,
  })
  isBusinessStay!: boolean;

  @Prop({
    required: true,
    type: Date,
  })
  checkIn!: Date;

  @Prop({
    required: true,
    type: Date,
  })
  checkOut!: Date;

  @Prop({
    required: true,
    type: Date,
    default: Date.now,
  })
  submittedAt!: Date;
}

export const GuestSchema = SchemaFactory.createForClass(Guest);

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

  @Prop({
    type: String,
    trim: true,
    maxLength: 100,
  })
  externalReference?: string;

  @Prop({
    required: true,
    type: Date,
  })
  checkIn!: Date;

  @Prop({
    required: true,
    type: Date,
  })
  checkOut!: Date;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(BookingStatus),
    default: BookingStatus.OPEN,
  })
  status!: BookingStatus;

  @Prop({
    type: Number,
    min: 1,
    max: 50,
  })
  expectedGuestCount?: number;

  @Prop({
    required: true,
    type: PublicAccessSchema,
  })
  publicAccess!: PublicAccess;

  @Prop({
    type: [GuestSchema],
    default: [],
  })
  guests!: Guest[];

  createdAt!: Date;
  updatedAt!: Date;
}

export const BookingSchema = SchemaFactory.createForClass(Booking);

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
    'publicAccess.tokenHash': 1,
  },
  {
    unique: true,
  },
);
