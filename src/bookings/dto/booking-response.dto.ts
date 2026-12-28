import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingStatus } from '../schemas/booking.schema';
import { GuestRegistrationResponseDto } from './guest-response.dto';

export class BookingResponseDto {
  @ApiProperty({ example: '507f1f77bcf86cd799439013' })
  id!: string;

  @ApiProperty({ example: '507f1f77bcf86cd799439012' })
  accommodationId!: string;

  @ApiProperty({
    description: 'Snapshot taken when the booking was created',
    example: 'Apartment Plzeň',
  })
  accommodationName!: string;

  @ApiPropertyOptional({ example: 'BOOKING-2026-001' })
  externalReference?: string;

  @ApiProperty({ example: '2026-08-10', format: 'date' })
  checkIn!: string;

  @ApiProperty({ example: '2026-08-14', format: 'date' })
  checkOut!: string;

  @ApiProperty({ enum: BookingStatus, enumName: 'BookingStatus' })
  status!: BookingStatus;

  @ApiProperty({ example: 3 })
  guestCount!: number;

  @ApiProperty({ example: '2026-07-01T09:00:00.000Z', format: 'date-time' })
  createdAt!: string;
}

export class BookingDetailResponseDto extends BookingResponseDto {
  @ApiProperty({ example: 2 })
  submittedGuestCount!: number;

  @ApiProperty({
    description:
      'Whether the guest link has been generated and is neither revoked nor expired',
    example: true,
  })
  hasActiveGuestLink!: boolean;

  @ApiProperty({ type: [GuestRegistrationResponseDto] })
  guestRegistrations!: GuestRegistrationResponseDto[];
}

export class CreateBookingResponseDto extends BookingResponseDto {
  @ApiProperty({
    description: 'Returned only once, when the booking is created',
  })
  coordinatorToken!: string;
}
