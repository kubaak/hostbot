import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SignUpDto {
  @ApiProperty({
    description: 'Email address (must be unique)',
    example: 'host@example.com',
    maxLength: 320,
  })
  @IsEmail({}, { message: 'Please provide a valid email address' })
  @MaxLength(320)
  email!: string;

  @ApiPropertyOptional({
    description: 'Display name for the host',
    example: 'John Doe',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  displayName?: string;

  @ApiProperty({
    description: 'Password (min 8 characters)',
    example: 'SecurePassword123!',
    minLength: 8,
  })
  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  password!: string;
}
