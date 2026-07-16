import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type HostDocument = HydratedDocument<Host>;

@Schema({
  collection: 'hosts',
  timestamps: true,
})
export class Host {
  @Prop({
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    maxlength: 320,
  })
  email!: string;

  @Prop({
    type: String,
    trim: true,
    maxlength: 200,
  })
  displayName?: string;

  @Prop({
    required: true,
    select: false,
  })
  passwordHash!: string;

  @Prop({
    default: true,
  })
  isActive!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export const HostSchema = SchemaFactory.createForClass(Host);
