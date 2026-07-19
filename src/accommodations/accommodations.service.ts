import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Accommodation } from './schemas/accommodation.schema';
import { CreateAccommodationDto } from './dto/create-accommodation.dto';
import { UpdateAccommodationDto } from './dto/update-accommodation.dto';
import { AccommodationResponseDto } from './dto/accommodation-response.dto';

@Injectable()
export class AccommodationsService {
  constructor(
    @InjectModel(Accommodation.name)
    private readonly accommodationModel: Model<Accommodation>,
  ) {}

  /**
   * Create a new accommodation for a host.
   */
  async create(
    hostId: string,
    createDto: CreateAccommodationDto,
  ): Promise<AccommodationResponseDto> {
    const hostObjectId = this.toHostObjectId(hostId);

    const accommodation = new this.accommodationModel({
      hostId: hostObjectId,
      name: createDto.name,
      address: createDto.address,
      timeZone: createDto.timeZone,
      isActive: true,
      ubyportConfig: createDto.ubyportConfig,
    });

    const savedAccommodation = await accommodation.save();

    return AccommodationResponseDto.fromDocument(savedAccommodation);
  }

  /**
   * Find all active accommodations for a host.
   */
  async findAll(hostId: string): Promise<AccommodationResponseDto[]> {
    const hostObjectId = this.toHostObjectId(hostId);

    const accommodations = await this.accommodationModel
      .find({
        hostId: hostObjectId,
        isActive: true,
      })
      .sort({ name: 1 })
      .exec();

    return accommodations.map((accommodation) =>
      AccommodationResponseDto.fromDocument(accommodation),
    );
  }

  /**
   * Find one active accommodation by ID for a host.
   */
  async findOne(
    hostId: string,
    accommodationId: string,
  ): Promise<AccommodationResponseDto> {
    const hostObjectId = this.toHostObjectId(hostId);
    const accommodationObjectId = this.toAccommodationObjectId(accommodationId);

    const accommodation = await this.accommodationModel
      .findOne({
        _id: accommodationObjectId,
        hostId: hostObjectId,
        isActive: true,
      })
      .exec();

    if (!accommodation) {
      throw new NotFoundException('Accommodation not found');
    }

    return AccommodationResponseDto.fromDocument(accommodation);
  }

  /**
   * Assert that an accommodation exists, is active, and belongs to the host.
   * Throws BadRequestException if validation fails.
   */
  async assertActiveOwnership(
    hostId: string,
    accommodationId: string,
  ): Promise<void> {
    const hostObjectId = this.toHostObjectId(hostId);
    const accommodationObjectId = this.toAccommodationObjectId(accommodationId);

    const accommodation = await this.accommodationModel
      .findOne({
        _id: accommodationObjectId,
        hostId: hostObjectId,
        isActive: true,
      })
      .exec();

    if (!accommodation) {
      throw new BadRequestException(
        'Accommodation not found or not accessible',
      );
    }
  }

  /**
   * Update an active accommodation for a host.
   */
  async update(
    hostId: string,
    accommodationId: string,
    updateDto: UpdateAccommodationDto,
  ): Promise<AccommodationResponseDto> {
    const hostObjectId = this.toHostObjectId(hostId);
    const accommodationObjectId = this.toAccommodationObjectId(accommodationId);

    const updates: Record<string, unknown> = {};

    if (updateDto.name !== undefined) {
      updates.name = updateDto.name;
    }

    if (updateDto.address !== undefined) {
      updates.address = updateDto.address;
    }

    if (updateDto.timeZone !== undefined) {
      updates.timeZone = updateDto.timeZone;
    }

    if (updateDto.ubyportConfig !== undefined) {
      updates.ubyportConfig = updateDto.ubyportConfig;
    }

    if (Object.keys(updates).length === 0) {
      throw new BadRequestException(
        'At least one accommodation field must be provided',
      );
    }

    const updatedAccommodation = await this.accommodationModel
      .findOneAndUpdate(
        {
          _id: accommodationObjectId,
          hostId: hostObjectId,
          isActive: true,
        },
        {
          $set: updates,
        },
        {
          returnDocument: 'after',
          runValidators: true,
        },
      )
      .exec();

    if (!updatedAccommodation) {
      throw new NotFoundException('Accommodation not found');
    }

    return AccommodationResponseDto.fromDocument(updatedAccommodation);
  }

  /**
   * Soft delete an accommodation by setting isActive to false.
   */
  async remove(hostId: string, accommodationId: string): Promise<void> {
    const hostObjectId = this.toHostObjectId(hostId);
    const accommodationObjectId = this.toAccommodationObjectId(accommodationId);

    const result = await this.accommodationModel
      .updateOne(
        {
          _id: accommodationObjectId,
          hostId: hostObjectId,
          isActive: true,
        },
        {
          $set: {
            isActive: false,
          },
        },
      )
      .exec();

    if (result.matchedCount === 0) {
      throw new NotFoundException('Accommodation not found');
    }
  }

  /**
   * Convert the authenticated host ID to an ObjectId.
   */
  private toHostObjectId(hostId: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(hostId)) {
      throw new UnauthorizedException();
    }

    return new Types.ObjectId(hostId);
  }

  /**
   * Convert an accommodation ID to an ObjectId or return not found.
   */
  private toAccommodationObjectId(accommodationId: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(accommodationId)) {
      throw new NotFoundException('Accommodation not found');
    }

    return new Types.ObjectId(accommodationId);
  }
}
