import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { JWT_STRATEGY_NAME, AUTH_COOKIE_NAME } from '../auth.constants';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { AuthenticatedHost } from '../interfaces/authenticated-host.interface';
import { HostsService } from '../../hosts/hosts.service';
import type { Request } from 'express';

function extractJwtFromCookie(request: Request): string | null {
  const cookies = request.cookies as Record<string, unknown> | undefined;
  const token = cookies?.[AUTH_COOKIE_NAME];

  return typeof token === 'string' ? token : null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, JWT_STRATEGY_NAME) {
  constructor(
    configService: ConfigService,
    private readonly hostsService: HostsService,
  ) {
    super({
      jwtFromRequest: extractJwtFromCookie,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
      ignoreExpiration: false,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedHost> {
    if (!payload.sub || !Types.ObjectId.isValid(payload.sub)) {
      throw new UnauthorizedException();
    }

    const host = await this.hostsService.findActiveById(payload.sub);

    if (!host) {
      throw new UnauthorizedException();
    }

    const tokenVersion: unknown = payload.sv === undefined ? 0 : payload.sv;
    if (
      typeof tokenVersion !== 'number' ||
      !Number.isInteger(tokenVersion) ||
      tokenVersion < 0
    ) {
      throw new UnauthorizedException();
    }

    if (tokenVersion !== (host.sessionVersion ?? 0)) {
      throw new UnauthorizedException();
    }

    return {
      hostId: host._id.toString(),
    };
  }
}
