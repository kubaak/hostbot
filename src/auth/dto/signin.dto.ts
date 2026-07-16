import { IsEmail, IsNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SignInDto {
  @ApiProperty({
    description: 'Email address',
    example: 'host@example.com',
    format: 'email',
  })
  @IsEmail({}, { message: 'Please provide a valid email address' })
  email!: string;

  @ApiProperty({
    description: 'Password',
    example: 'SecurePassword123!',
    writeOnly: true,
  })
  @IsString()
  @IsNotEmpty()
  password!: string;
}
