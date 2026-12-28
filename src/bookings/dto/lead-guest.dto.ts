import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../common/transformers/trim.decorator';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import type { LeadGuest } from '../schemas/booking.schema';
import { RegistrationAuthor } from '../schemas/registration-author.enum';
import { GuestDetailsResponseDto } from './guest-response.dto';

/**
 * The lead guest's name. The limits match a guest's given names and
 * surname.
 */
export class LeadGuestDto {
  @ApiProperty({ example: 'John Michael', maxLength: 150 })
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(150)
  firstName!: string;

  @ApiProperty({ example: 'Smith', maxLength: 100 })
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  lastName!: string;
}

type LeadGuestSummary = Pick<
  LeadGuest,
  '_id' | 'firstName' | 'lastName' | 'status' | 'author' | 'updatedAt'
>;

/** The lead guest without its details: for lists and the coordinator's booking. */
export class LeadGuestSummaryResponseDto {
  @ApiProperty({ example: '507f1f77bcf86cd799439016' })
  readonly id: string;

  @ApiProperty({ example: 'John Michael' })
  readonly firstName: string;

  @ApiProperty({ example: 'Smith' })
  readonly lastName: string;

  @ApiProperty({
    enum: GuestRegistrationStatus,
    enumName: 'GuestRegistrationStatus',
    example: GuestRegistrationStatus.Pending,
  })
  readonly status: GuestRegistrationStatus;

  @ApiPropertyOptional({
    description:
      'Who entered the current details, the host or the coordinator; absent while pending',
    enum: RegistrationAuthor,
    enumName: 'RegistrationAuthor',
    example: RegistrationAuthor.Coordinator,
  })
  readonly author?: RegistrationAuthor;

  @ApiPropertyOptional({
    description:
      'Last save time, for the expectedUpdatedAt precondition of a write',
    example: '2026-07-15T14:00:00.000Z',
    format: 'date-time',
  })
  readonly updatedAt?: string;

  constructor(lead: LeadGuestSummary) {
    this.id = lead._id.toString();
    this.firstName = lead.firstName;
    this.lastName = lead.lastName;
    this.status = lead.status;
    this.author = lead.author;
    this.updatedAt = lead.updatedAt?.toISOString();
  }
}

/** The lead guest's registration, for the host and the coordinator. */
export class LeadGuestResponseDto extends LeadGuestSummaryResponseDto {
  @ApiPropertyOptional({
    description:
      'Once submitted; surname and givenNames repeat the lead guest’s name',
    type: GuestDetailsResponseDto,
  })
  readonly details?: GuestDetailsResponseDto;

  @ApiPropertyOptional({
    example: '2026-07-15T10:30:00.000Z',
    format: 'date-time',
  })
  readonly submittedAt?: string;

  constructor(
    lead: LeadGuestSummary & Pick<LeadGuest, 'submittedAt'>,
    details: GuestDetailsResponseDto | undefined,
  ) {
    super(lead);
    this.details = details;
    this.submittedAt = lead.submittedAt?.toISOString();
  }
}
