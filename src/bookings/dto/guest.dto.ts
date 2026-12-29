import {
  Allow,
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Trim } from '../../common/transformers/trim.decorator';
import { IsDateOnly } from '../../common/validation/decorators/is-date-only-validator';
import { CitizenshipCode } from '../schemas/citizenship-code.enum';
import { PurposeCode } from '../schemas/purpose-code.enum';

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
    description: 'Citizenship country code (ISO 3166-1 alpha-3)',
    enum: CitizenshipCode,
    enumName: 'CitizenshipCode',
    example: CitizenshipCode.USA,
  })
  @IsEnum(CitizenshipCode, {
    message: 'Citizenship code must be a supported country code',
  })
  citizenshipCode!: CitizenshipCode;

  @ApiPropertyOptional({
    description:
      'Purpose of stay code. Required without Czech permanent residence; ' +
      'ignored and cleared with it.',
    enum: PurposeCode,
    enumName: 'PurposeCode',
    example: PurposeCode.Tourism,
  })
  @ValidateIf(
    (guest: GuestDto) => guest.hasPermanentResidenceInCzechRepublic !== true,
  )
  @IsEnum(PurposeCode, {
    message: 'Purpose code must be a supported purpose of stay code',
  })
  purposeCode?: PurposeCode;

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
      'null for a lead guest that was never saved. A mismatch is rejected ' +
      'with 409. Omit to skip the check.',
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

/** A coordinator's write of one guest registration's details. */
export class CoordinatorGuestSubmissionDto extends GuestDto {
  @ApiPropertyOptional({
    description:
      'Required to write over guest-written details, which the coordinator ' +
      'never sees: the guest’s details are discarded. Without it such a ' +
      'write is rejected with 409.',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  replaceGuestDetails?: boolean;
}

/**
 * A new guest registration's details, from a guest, the coordinator or the
 * host. There is no registration yet, so there is no `expectedUpdatedAt`
 * precondition.
 */
export class NewGuestSubmissionDto extends OmitType(GuestDto, [
  'expectedUpdatedAt',
] as const) {}
