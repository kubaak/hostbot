import {
  IsBoolean,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Trim } from '../../common/transformers/trim.decorator';
import { IsDateOnly } from '../../common/validation/decorators/is-date-only-validator';

export class GuestDto {
  @ApiProperty({
    description: 'Guest surname',
    example: 'Smith',
  })
  @IsString()
  @Trim()
  surname!: string;

  @ApiProperty({
    description: 'Guest given names',
    example: 'John Michael',
  })
  @IsString()
  @Trim()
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

  @ApiProperty({
    description: 'Purpose code (2 digits)',
    example: '10',
  })
  @IsString()
  @Length(2, 2)
  @Matches(/^\d{2}$/, {
    message: 'Purpose code must be 2 digits',
  })
  purposeCode!: string;

  @ApiProperty({
    description: 'Passport or ID document number',
    example: '123456789',
  })
  @IsString()
  @Trim()
  documentNumber!: string;

  @ApiPropertyOptional({
    description: 'Visa number if applicable',
    example: null,
  })
  @IsOptional()
  @IsString()
  @Trim()
  visaNumber?: string | null;

  @ApiProperty({
    description: 'Permanent home address',
    example: '123 Main Street, Boston, USA',
  })
  @IsString()
  @Trim()
  permanentHomeAddress!: string;

  @ApiProperty({
    description: 'Has permanent residence in Czech Republic',
    example: false,
  })
  @IsBoolean()
  hasPermanentResidenceInCzechRepublic!: boolean;

  @ApiProperty({
    description: 'Is this a business stay',
    example: false,
  })
  @IsBoolean()
  isBusinessStay!: boolean;
}
