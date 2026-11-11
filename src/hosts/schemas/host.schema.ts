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

  /** Absent for hosts who only sign in with Google. */
  @Prop({
    type: String,
    select: false,
  })
  passwordHash?: string;

  /** Google account subject ("sub"); stable identifier, unlike email. */
  @Prop({
    type: String,
    select: false,
  })
  googleSub?: string;

  /**
   * Session version carried in the JWT (`sv`). Incremented when an existing
   * host is first linked to Google, so every session issued before the link
   * (e.g. by a pre-registering attacker) stops working. Absent means 0.
   */
  @Prop({ type: Number, min: 0, validate: Number.isInteger })
  sessionVersion?: number;

  @Prop({
    default: true,
  })
  isActive!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export const HostSchema = SchemaFactory.createForClass(Host);

// Partial so hosts without a Google link don't collide on a missing value.
// autoIndex is off in production: this index needs a separate rollout there.
HostSchema.index(
  { googleSub: 1 },
  { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } },
);
