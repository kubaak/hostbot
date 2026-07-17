import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Trim } from '../../common/transformers/trim.decorator';

export class UbyportConfigDto {
  @ApiProperty({
    description: 'UbyPort accommodation identifier',
    example: '12345',
    maxLength: 100,
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accommodationId!: string;

  @ApiProperty({
    description: 'UbyPort accommodation code',
    example: 'ABC123',
    maxLength: 100,
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accommodationCode!: string;

  @ApiProperty({
    description: 'UbyPort reporting email address',
    example: 'reports@example.com',
    maxLength: 320,
  })
  @Trim()
  @IsEmail()
  @MaxLength(320)
  email!: string;
}
