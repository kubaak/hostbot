import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { AccommodationDocument } from '../schemas/accommodation.schema';

export class UbyportConfigResponseDto {
  @ApiProperty({ example: '12345' })
  accommodationId!: string;

  @ApiProperty({ example: 'ABC123' })
  accommodationCode!: string;

  @ApiProperty({ example: 'reports@example.com' })
  email!: string;
}

export class AccommodationResponseDto {
  @ApiProperty({
    example: '507f1f77bcf86cd799439011',
  })
  id!: string;

  @ApiProperty({
    example: 'Apartments XYZ',
  })
  name!: string;

  @ApiPropertyOptional({
    example: 'Main Street 10, Prague',
  })
  address?: string;

  @ApiProperty({
    example: 'Europe/Prague',
  })
  timeZone!: string;

  @ApiProperty({
    example: true,
  })
  isActive!: boolean;

  @ApiPropertyOptional({
    description: 'UbyPort integration configuration',
    type: () => UbyportConfigResponseDto,
  })
  ubyportConfig?: UbyportConfigResponseDto;

  @ApiProperty({
    example: '2026-07-14T15:00:00.000Z',
    format: 'date-time',
  })
  createdAt!: string;

  @ApiProperty({
    example: '2026-07-14T15:00:00.000Z',
    format: 'date-time',
  })
  updatedAt!: string;

  static fromDocument(
    document: AccommodationDocument,
  ): AccommodationResponseDto {
    return Object.assign(new AccommodationResponseDto(), {
      id: document._id.toString(),
      name: document.name,
      address: document.address,
      isActive: document.isActive,
      timeZone: document.timeZone,
      ubyportConfig: document.ubyportConfig
        ? {
            accommodationId: document.ubyportConfig.accommodationId,
            accommodationCode: document.ubyportConfig.accommodationCode,
            email: document.ubyportConfig.email,
          }
        : undefined,
      createdAt: document.createdAt.toISOString(),
      updatedAt: document.updatedAt.toISOString(),
    });
  }
}
