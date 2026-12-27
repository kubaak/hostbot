import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { PublicAccessCookie } from '../public-access-cookie.enum';

/** The guest link token from its cookie; a 401 without it. */
export const GuestLinkToken = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<Request>();
    const token = request.cookies?.[PublicAccessCookie.GuestLink] as
      string | undefined;

    if (!token) {
      throw new UnauthorizedException('Guest access is required');
    }

    return token;
  },
);
