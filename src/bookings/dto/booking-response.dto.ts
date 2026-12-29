import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingStatus } from '../schemas/booking.schema';
import { GuestRegistrationResponseDto } from './guest-response.dto';
import {
  LeadGuestResponseDto,
  LeadGuestSummaryResponseDto,
} from './lead-guest.dto';

/** What every booking response has; each says how much of the lead guest. */
class BookingBaseResponseDto {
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

  @ApiProperty({
    description: 'All guests: the lead guest plus the extra guests',
    example: 3,
  })
  guestCount!: number;

  @ApiProperty({ example: '2026-07-01T09:00:00.000Z', format: 'date-time' })
  createdAt!: string;
}

export class BookingResponseDto extends BookingBaseResponseDto {
  @ApiProperty({ type: LeadGuestSummaryResponseDto })
  leadGuest!: LeadGuestSummaryResponseDto;
}

export class BookingDetailResponseDto extends BookingBaseResponseDto {
  @ApiProperty({ type: LeadGuestResponseDto })
  leadGuest!: LeadGuestResponseDto;

  @ApiProperty({
    description: 'Submitted registrations, the lead guest included',
    example: 2,
  })
  submittedGuestCount!: number;

  @ApiProperty({
    description:
      'Whether the guest link has been generated and is neither revoked nor expired',
    example: true,
  })
  hasActiveGuestLink!: boolean;

  @ApiProperty({
    description:
      'The extra guests registered so far, in the order they were added; the lead guest is not among them',
    type: [GuestRegistrationResponseDto],
  })
  guestRegistrations!: GuestRegistrationResponseDto[];
}

export class CreateBookingResponseDto extends BookingResponseDto {
  @ApiProperty({
    description: 'Returned only once, when the booking is created',
  })
  coordinatorToken!: string;
}
