import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import { CitizenshipCode } from '../schemas/citizenship-code.enum';
import { PurposeCode } from '../schemas/purpose-code.enum';
import { RegistrationAuthor } from '../schemas/registration-author.enum';

export class GuestSessionResponseDto {
  @ApiProperty({ example: '507f1f77bcf86cd799439015' })
  guestId!: string;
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

export class PublicGuestRegistrationResponseDto {
  @ApiProperty({ example: '507f1f77bcf86cd799439015' })
  guestId!: string;

  @ApiProperty({ example: 'Apartment Plzeň' })
  accommodationName!: string;

  @ApiProperty({ example: '2026-08-10', format: 'date' })
  bookingCheckIn!: string;

  @ApiProperty({ example: '2026-08-14', format: 'date' })
  bookingCheckOut!: string;

  @ApiProperty({
    enum: GuestRegistrationStatus,
    enumName: 'GuestRegistrationStatus',
    example: GuestRegistrationStatus.Pending,
  })
  status!: GuestRegistrationStatus;

  @ApiPropertyOptional({ type: GuestDetailsResponseDto })
  details?: GuestDetailsResponseDto;

  @ApiProperty({
    description:
      'True when the registration is submitted but its details are ' +
      'guest-written, which no guest link shows. A save replaces them.',
    example: false,
  })
  detailsHidden!: boolean;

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
    description:
      'Only on guest writes: true when the details are guest-written, which ' +
      'no guest link shows, so they are left out of the response',
    example: false,
  })
  detailsHidden?: boolean;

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
