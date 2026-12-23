import {
  Allow,
  IsBoolean,
  IsISO8601,
  IsNotEmpty,
  IsMongoId,
  MaxLength,
  IsOptional,
  IsString,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Trim } from '../../common/transformers/trim.decorator';
import { IsDateOnly } from '../../common/validation/decorators/is-date-only-validator';

const RFC3339_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Guest details input for host and guest writes. The text limits mirror the
 * GuestDetails schema, so invalid input is a 400 rather than a failed save.
 */
export class GuestDto {
  @ApiProperty({
    description: 'Guest surname',
    example: 'Smith',
  })
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  surname!: string;

  @ApiProperty({
    description: 'Guest given names',
    example: 'John Michael',
  })
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(150)
  givenNames!: string;

  @ApiProperty({
    description: 'Date of birth in YYYY-MM-DD format',
    example: '1988-05-12',
  })
  @IsDateOnly()
  dateOfBirth!: string;

  @ApiProperty({
    description: 'Citizenship country code (3 uppercase letters)',
    example: 'USA',
  })
  @IsString()
  @Length(3, 3)
  @Matches(/^[A-Z]{3}$/, {
    message: 'Citizenship code must be 3 uppercase letters',
  })
  citizenshipCode!: string;

  @ApiPropertyOptional({
    description:
      'Purpose code (2 digits). Required without Czech permanent residence; ' +
      'ignored and cleared with it.',
    example: '10',
  })
  @ValidateIf(
    (guest: GuestDto) => guest.hasPermanentResidenceInCzechRepublic !== true,
  )
  @IsString()
  @Length(2, 2)
  @Matches(/^\d{2}$/, {
    message: 'Purpose code must be 2 digits',
  })
  purposeCode?: string;

  @ApiProperty({
    description: 'Passport or ID document number',
    example: '123456789',
  })
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  documentNumber!: string;

  @ApiPropertyOptional({
    description:
      'Visa number if applicable. Ignored and cleared with Czech permanent ' +
      'residence.',
    example: null,
  })
  @IsOptional()
  @IsString()
  @Trim({ emptyToUndefined: true })
  @MaxLength(100)
  visaNumber?: string;

  @ApiProperty({
    description: 'Permanent home address',
    example: '123 Main Street, Boston, USA',
  })
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(500)
  permanentHomeAddress!: string;

  @ApiProperty({
    description: 'Has permanent residence in Czech Republic',
    example: false,
  })
  @IsBoolean()
  hasPermanentResidenceInCzechRepublic!: boolean;

  @ApiPropertyOptional({
    description:
      'Precondition: the registration updatedAt the draft was based on, or ' +
      'null if it was never saved. A mismatch is rejected with 409. Omit to ' +
      'skip the check.',
    format: 'date-time',
    nullable: true,
  })
  @Allow()
  @ValidateIf((_, value) => value !== undefined && value !== null)
  // ISO 8601 also allows week and ordinal dates ('2026-W29-3', '2026-196'),
  // which Date cannot parse and would never match, so require a date-time.
  @Matches(RFC3339_DATE_TIME, {
    message: 'expectedUpdatedAt must be an ISO 8601 date-time',
  })
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string | null;
}

/** Identity precondition prevents a cookie switch from retargeting a draft. */
export class PublicGuestSubmissionDto extends GuestDto {
  @ApiProperty({ description: 'Registration identity from the guest context' })
  @IsMongoId()
  guestId!: string;
}
