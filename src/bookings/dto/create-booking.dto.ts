import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsAfter } from '../../common/validation/decorators/is-after.decorator';
import { IsDateOnly } from '../../common/validation/decorators/is-date-only-validator';

export class CreateBookingDto {
  @ApiPropertyOptional({
    description: 'External reference for the booking',
    example: 'BOOKING-2026-001',
  })
  @IsOptional()
  @IsString()
  externalReference?: string;

  @ApiProperty({
    description: 'Check-in date in YYYY-MM-DD format',
    example: '2026-08-10',
  })
  @IsDateOnly({
    message: 'Check-in date must be in YYYY-MM-DD format',
  })
  checkIn!: string;

  @ApiProperty({
    description: 'Check-out date in YYYY-MM-DD format',
    example: '2026-08-14',
  })
  @IsDateOnly({
    message: 'Check-out date must be in YYYY-MM-DD format',
  })
  @IsAfter('checkIn', {
    message: 'checkOut must be after checkIn',
  })
  checkOut!: string;

  @ApiProperty({
    description: 'Number of guest registration slots to create',
    example: 3,
    minimum: 1,
    maximum: 50,
  })
  @IsInt()
  @Min(1)
  @Max(50)
  guestCount!: number;
}
