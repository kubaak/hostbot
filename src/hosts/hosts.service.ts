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
