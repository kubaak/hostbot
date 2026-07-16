import { HostResponseDto } from '../../hosts/dto/host-response.dto';
import { ApiProperty } from '@nestjs/swagger';

export class SignInResponseDto {
  @ApiProperty({
    type: () => HostResponseDto,
    description: 'Authenticated host information',
  })
  host!: HostResponseDto;
}
