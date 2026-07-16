import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { HostDocument } from '../schemas/host.schema';

export class HostResponseDto {
  @ApiProperty({
    example: '6877bc22d42d9bdc133e78a1',
  })
  id!: string;

  @ApiProperty({
    example: 'host@example.com',
  })
  email!: string;

  @ApiPropertyOptional({
    example: 'Apartments XYZ',
  })
  displayName?: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({
    example: '2026-07-15T12:00:00.000Z',
    format: 'date-time',
  })
  createdAt!: string;

  static fromDocument(host: HostDocument): HostResponseDto {
    return {
      id: host._id.toString(),
      email: host.email,
      displayName: host.displayName,
      isActive: host.isActive,
      createdAt: host.createdAt.toISOString(),
    };
  }
}
