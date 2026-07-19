import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UbyportConfigDto } from './ubyport-config.dto';
import { Trim } from '../../common/transformers/trim.decorator';

export class CreateAccommodationDto {
  @ApiProperty({
    description: 'Name of the accommodation',
    example: 'Apartments XYZ',
    maxLength: 200,
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({
    description: 'Address of the accommodation',
    example: 'Main Street 10, Prague',
    maxLength: 500,
  })
  @Trim({
    emptyToUndefined: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiProperty({
    description: 'Timezone of the accommodation (IANA timezone string)',
    example: 'Europe/Prague',
  })
  @IsString()
  @IsNotEmpty()
  timeZone!: string;

  @ApiPropertyOptional({
    description: 'UbyPort integration configuration',
    type: UbyportConfigDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => UbyportConfigDto)
  ubyportConfig?: UbyportConfigDto;
}
