import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { MongoServerError } from 'mongodb';
import { Model, Types } from 'mongoose';
import { hash } from 'bcrypt';
import { Host, HostDocument } from './schemas/host.schema';
import { SignUpDto } from '../auth/dto/signup.dto';
import { HostResponseDto } from './dto/host-response.dto';

const SALT_ROUNDS = 12;
const MAX_DISPLAY_NAME_LENGTH = 200;

export type GoogleHostResolution =
  | { status: 'ok'; host: HostDocument }
  | { status: 'inactive' | 'conflict' | 'email_not_authoritative' };

@Injectable()
export class HostsService {
  constructor(
    @InjectModel(Host.name)
    private readonly hostModel: Model<Host>,
  ) {}

  async signup(dto: SignUpDto): Promise<HostResponseDto> {
    const email = this.normalizeEmail(dto.email);

    const existingHost = await this.hostModel.exists({ email });

    if (existingHost) {
      throw new ConflictException('A host with this email already exists');
    }

    const passwordHash = await hash(dto.password, SALT_ROUNDS);

    try {
      const host = await this.hostModel.create({
        email,
        displayName: dto.displayName?.trim() || undefined,
        passwordHash,
        isActive: true,
      });

      return HostResponseDto.fromDocument(host);
    } catch (error: unknown) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new ConflictException('A host with this email already exists');
      }

      throw error;
    }
  }

  async findByEmailWithPassword(email: string): Promise<HostDocument | null> {
    const normalizedEmail = this.normalizeEmail(email);

    return this.hostModel
      .findOne({ email: normalizedEmail })
      .select('+passwordHash')
      .exec();
  }

  /**
   * Resolves the host for a verified Google identity: by googleSub, else by
   * email (auto-linking a host that has no Google account yet), else creates a
   * password-less host. The caller must have verified the email with Google.
   * Linking an existing host additionally requires `emailAuthoritative` (Google
   * itself vouches for the address' domain); otherwise the host is left untouched.
   * Linking removes the host's password so a pre-registered credential cannot
   * outlive the takeover.
   */
  async findOrCreateFromGoogle(input: {
    googleSub: string;
    email: string;
    displayName?: string;
    emailAuthoritative: boolean;
  }): Promise<GoogleHostResolution> {
    const email = this.normalizeEmail(input.email);

    for (let attempt = 0; attempt < 2; attempt++) {
      const resolved = await this.resolveExistingGoogleHost(
        input.googleSub,
        email,
        input.emailAuthoritative,
      );

      if (resolved) {
        return resolved;
      }

      try {
        const host = await this.hostModel.create({
          email,
          displayName:
            input.displayName?.trim().slice(0, MAX_DISPLAY_NAME_LENGTH) ||
            undefined,
          googleSub: input.googleSub,
          isActive: true,
        });

        return { status: 'ok', host };
      } catch (error: unknown) {
        // Lost a race with a concurrent signup/sign-in: look up once more.
        if (
          !(error instanceof MongoServerError && error.code === 11000) ||
          attempt === 1
        ) {
          throw error;
        }
      }
    }

    return { status: 'conflict' };
  }

  private async resolveExistingGoogleHost(
    googleSub: string,
    email: string,
    emailAuthoritative: boolean,
  ): Promise<GoogleHostResolution | null> {
    const bySub = await this.hostModel
      .findOne({ googleSub })
      .select('+googleSub')
      .exec();

    if (bySub) {
      return bySub.isActive
        ? { status: 'ok', host: bySub }
        : { status: 'inactive' };
    }

    const byEmail = await this.hostModel
      .findOne({ email })
      .select('+googleSub')
      .exec();

    if (!byEmail) {
      return null;
    }

    if (!byEmail.isActive) {
      return { status: 'inactive' };
    }

    if (byEmail.googleSub) {
      return { status: 'conflict' };
    }

    if (!emailAuthoritative) {
      return { status: 'email_not_authoritative' };
    }

    // The filter repeats the read conditions so a host deactivated or changed
    // since the read above is not linked. Bumping sessionVersion in the same
    // atomic update invalidates every session issued before the link.
    await this.hostModel
      .updateOne(
        {
          _id: byEmail._id,
          email,
          isActive: true,
          googleSub: { $exists: false },
        },
        {
          $set: { googleSub },
          $unset: { passwordHash: 1 },
          $inc: { sessionVersion: 1 },
        },
      )
      .exec();

    const linked = await this.hostModel
      .findById(byEmail._id)
      .select('+googleSub')
      .exec();

    if (!linked) {
      return { status: 'conflict' };
    }

    if (!linked.isActive) {
      return { status: 'inactive' };
    }

    return linked.googleSub === googleSub
      ? { status: 'ok', host: linked }
      : { status: 'conflict' };
  }

  async findActiveById(hostId: string): Promise<HostDocument | null> {
    if (!Types.ObjectId.isValid(hostId)) {
      return null;
    }

    return this.hostModel
      .findOne({
        _id: new Types.ObjectId(hostId),
        isActive: true,
      })
      .exec();
  }

  async getResponseById(hostId: string): Promise<HostResponseDto> {
    if (!Types.ObjectId.isValid(hostId)) {
      throw new NotFoundException('Host not found');
    }

    const host = await this.hostModel.findById(hostId).exec();

    if (!host) {
      throw new NotFoundException('Host not found');
    }

    return HostResponseDto.fromDocument(host);
  }

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }
}
