import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import { RegistrationAuthor } from '../schemas/registration-author.enum';

export class CoordinatorGuestSlotResponseDto {
  @ApiProperty({ example: '507f1f77bcf86cd799439015' })
  id!: string;

  @ApiProperty({
    enum: GuestRegistrationStatus,
    enumName: 'GuestRegistrationStatus',
    example: GuestRegistrationStatus.Pending,
  })
  status!: GuestRegistrationStatus;

  @ApiPropertyOptional({
    description:
      'Guest surname, once submitted. Of guest-written details the ' +
      'coordinator sees only the name.',
    example: 'Smith',
  })
  surname?: string;

  @ApiPropertyOptional({
    description: 'Guest given names, once submitted',
    example: 'John Michael',
  })
  givenNames?: string;

  @ApiPropertyOptional({
    description:
      'Who entered the current details; absent while pending. Guest-written ' +
      'details are never shown to the coordinator, only replaced.',
    enum: RegistrationAuthor,
    enumName: 'RegistrationAuthor',
    example: RegistrationAuthor.Coordinator,
  })
  author?: RegistrationAuthor;

  @ApiPropertyOptional({
    description:
      'Last save time, for the expectedUpdatedAt precondition of a write',
    example: '2026-07-15T14:00:00.000Z',
    format: 'date-time',
  })
  updatedAt?: string;
}

export class CoordinatorSessionResponseDto {
  @ApiProperty({
    description: 'The booking this coordinator session gives access to',
    example: '507f1f77bcf86cd799439011',
  })
  bookingId!: string;
}

export class CoordinatorBookingResponseDto {
  @ApiProperty({
    description:
      'Lets the client check that the cookie still belongs to the booking it shows',
    example: '507f1f77bcf86cd799439011',
  })
  bookingId!: string;

  @ApiProperty({ example: 'Apartment Plzeň' })
  accommodationName!: string;

  @ApiProperty({ example: '2026-08-10', format: 'date' })
  checkIn!: string;

  @ApiProperty({ example: '2026-08-14', format: 'date' })
  checkOut!: string;

  @ApiProperty({ example: 3 })
  guestCount!: number;

  @ApiProperty({ example: 2 })
  submittedGuestCount!: number;

  @ApiProperty({
    description:
      'Whether the guest link has been generated and is neither revoked nor expired',
    example: true,
  })
  hasActiveGuestLink!: boolean;

  @ApiProperty({ type: [CoordinatorGuestSlotResponseDto] })
  guestRegistrations!: CoordinatorGuestSlotResponseDto[];
}

export class RegenerateCoordinatorTokenResponseDto {
  @ApiProperty({
    description: 'New coordinator bearer token - shown only once',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  coordinatorToken!: string;
}

export class GuestLinkTokenResponseDto {
  @ApiProperty({
    description:
      'The booking’s new guest link token, shared by all its guests - shown only once',
    example: 'abc123xyz...',
  })
  guestLinkToken!: string;
}

export class ReleaseRegistrationResponseDto {
  @ApiProperty({
    example: true,
  })
  released!: boolean;
}

export class RevokeAccessResponseDto {
  @ApiProperty({
    example: true,
  })
  revoked!: boolean;
}
