import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare } from 'bcrypt';
import type { HostDocument } from '../hosts/schemas/host.schema';
import { HostsService } from '../hosts/hosts.service';
import { HostResponseDto } from '../hosts/dto/host-response.dto';
import { SignInDto } from './dto/signin.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';

export interface SigninResult {
  accessToken: string;
  host: HostResponseDto;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly hostsService: HostsService,
    private readonly jwtService: JwtService,
  ) {}

  async signin(dto: SignInDto): Promise<SigninResult> {
    const host = await this.hostsService.findByEmailWithPassword(dto.email);

    if (!host) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Google-only hosts have no password; answer exactly like a wrong password.
    if (!host.passwordHash) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const validPassword = await compare(dto.password, host.passwordHash);

    if (!validPassword || !host.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.issueSession(host);
  }

  /**
   * Signs the session JWT for an already-authenticated, active host. The token
   * carries the session version of the given snapshot, so callers must pass the
   * host as read before authenticating (password signin) or after linking.
   */
  async issueSession(host: HostDocument): Promise<SigninResult> {
    const payload: JwtPayload = {
      sub: host._id.toString(),
      sv: host.sessionVersion ?? 0,
    };

    const accessToken = await this.jwtService.signAsync(payload);

    return {
      accessToken,
      host: HostResponseDto.fromDocument(host),
    };
  }
}
