import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import { CitizenshipCode } from '../schemas/citizenship-code.enum';
import { PurposeCode } from '../schemas/purpose-code.enum';
import { RegistrationAuthor } from '../schemas/registration-author.enum';

export class GuestSessionResponseDto {
  @ApiProperty({
    description: 'The booking this guest link belongs to',
    example: '507f1f77bcf86cd799439011',
  })
  bookingId!: string;
}

/**
 * Whether a guest can be added through the guest link now: `available`
 * while a registration is pending, `full` with none pending.
 */
export enum NewGuestAvailability {
  Available = 'available',
  Full = 'full',
}

export class GuestDetailsResponseDto {
  @ApiProperty({ example: 'Smith' })
  surname!: string;

  @ApiProperty({ example: 'John Michael' })
  givenNames!: string;

  @ApiProperty({ example: '1988-05-12', format: 'date' })
  dateOfBirth!: string;

  @ApiProperty({
    enum: CitizenshipCode,
    enumName: 'CitizenshipCode',
    example: CitizenshipCode.USA,
  })
  citizenshipCode!: CitizenshipCode;

  @ApiPropertyOptional({
    enum: PurposeCode,
    enumName: 'PurposeCode',
    example: PurposeCode.Tourism,
  })
  purposeCode?: PurposeCode;

  @ApiPropertyOptional({ example: '123456789' })
  documentNumber?: string;

  @ApiPropertyOptional({ example: 'V12345678' })
  visaNumber?: string;

  @ApiPropertyOptional({ example: '123 Main Street, Boston, USA' })
  permanentHomeAddress?: string;

  @ApiProperty({ example: false })
  hasPermanentResidenceInCzechRepublic!: boolean;
}

export class GuestRegistrationResponseDto {
  @ApiProperty({ example: '507f1f77bcf86cd799439015' })
  id!: string;

  @ApiProperty({
    enum: GuestRegistrationStatus,
    enumName: 'GuestRegistrationStatus',
    example: GuestRegistrationStatus.Submitted,
  })
  status!: GuestRegistrationStatus;

  @ApiPropertyOptional({ type: GuestDetailsResponseDto })
  details?: GuestDetailsResponseDto;

  @ApiPropertyOptional({
    description: 'Who entered the current details; absent while pending',
    enum: RegistrationAuthor,
    enumName: 'RegistrationAuthor',
    example: RegistrationAuthor.Guest,
  })
  author?: RegistrationAuthor;

  @ApiPropertyOptional({
    example: '2026-07-15T10:30:00.000Z',
    format: 'date-time',
  })
  submittedAt?: string;

  @ApiPropertyOptional({
    example: '2026-07-15T14:00:00.000Z',
    format: 'date-time',
  })
  updatedAt?: string;
}

/** What the guest link shows: the booking basics, never any registration. */
export class GuestBookingContextResponseDto {
  @ApiProperty({
    description:
      'Lets the client check that the guest link cookie still belongs to the booking it shows',
    example: '507f1f77bcf86cd799439011',
  })
  bookingId!: string;

  @ApiProperty({ example: 'Apartment Plzeň' })
  accommodationName!: string;

  @ApiProperty({ example: '2026-08-10', format: 'date' })
  checkIn!: string;

  @ApiProperty({ example: '2026-08-14', format: 'date' })
  checkOut!: string;

  @ApiProperty({
    enum: NewGuestAvailability,
    enumName: 'NewGuestAvailability',
    example: NewGuestAvailability.Available,
  })
  newGuests!: NewGuestAvailability;
}

/**
 * A guest's submission went through. It carries no registration: the
 * guest can't read back or correct what they submitted.
 */
export class GuestSubmissionResponseDto {
  @ApiProperty({
    description: 'The booking the registration was submitted to',
    example: '507f1f77bcf86cd799439011',
  })
  bookingId!: string;
}
