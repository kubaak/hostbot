import { Type } from 'class-transformer';
import {
  IsDefined,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { LeadGuestDto } from './lead-guest.dto';
import { IsDateOnly } from '../../common/validation/decorators/is-date-only-validator';
import { IsAfter } from '../../common/validation/decorators/is-after.decorator';
import { Trim } from '../../common/transformers/trim.decorator';

export class UpdateBookingDto {
  /**
   * Require both booking dates whenever either one is changed.
   */
  @ApiPropertyOptional({
    format: 'date',
    example: '2026-08-10',
  })
  @ValidateIf(
    (dto: UpdateBookingDto) =>
      dto.checkIn !== undefined || dto.checkOut !== undefined,
  )
  @IsDefined()
  @IsDateOnly()
  checkIn?: string;

  @ApiPropertyOptional({
    format: 'date',
    example: '2026-08-15',
  })
  @ValidateIf(
    (dto: UpdateBookingDto) =>
      dto.checkIn !== undefined || dto.checkOut !== undefined,
  )
  @IsDefined()
  @IsDateOnly()
  @IsAfter('checkIn')
  checkOut?: string;

  @ApiPropertyOptional({
    maxLength: 100,
  })
  @IsOptional()
  @Trim({
    emptyToUndefined: true,
  })
  @IsString()
  @MaxLength(100)
  externalReference?: string;

  /** Renames the lead guest; it can't be removed, so null is rejected. */
  @ApiPropertyOptional({
    type: LeadGuestDto,
  })
  @ValidateIf((dto: UpdateBookingDto) => dto.leadGuest !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => LeadGuestDto)
  leadGuest?: LeadGuestDto;

  /**
   * All guests: the lead guest plus the extra guests. It can't be lower
   * than the registrations already added plus the lead guest (409): release
   * registrations first.
   */
  @ApiPropertyOptional({
    minimum: 1,
    maximum: 50,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  guestCount?: number;
}
