import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type AccommodationDocument = HydratedDocument<Accommodation>;

@Schema({
  _id: false,
})
export class UbyportConfig {
  @Prop({
    required: true,
    trim: true,
  })
  accommodationId!: string;

  @Prop({
    required: true,
    trim: true,
  })
  accommodationCode!: string;

  @Prop({
    required: true,
    trim: true,
    lowercase: true,
  })
  email!: string;
}

export const UbyportConfigSchema = SchemaFactory.createForClass(UbyportConfig);

@Schema({
  timestamps: true,
  collection: 'accommodations',
})
export class Accommodation {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    required: true,
  })
  hostId!: Types.ObjectId;

  @Prop({
    required: true,
    trim: true,
    maxlength: 200,
  })
  name!: string;

  @Prop({
    trim: true,
    maxlength: 500,
  })
  address?: string;

  @Prop({
    default: true,
  })
  isActive!: boolean;

  @Prop({
    required: true,
    type: String,
    default: 'Europe/Prague',
  })
  timeZone!: string;

  @Prop({
    type: UbyportConfigSchema,
  })
  ubyportConfig?: UbyportConfig;

  createdAt!: Date;
  updatedAt!: Date;
}

export const AccommodationSchema = SchemaFactory.createForClass(Accommodation);

AccommodationSchema.index({
  hostId: 1,
  isActive: 1,
});
