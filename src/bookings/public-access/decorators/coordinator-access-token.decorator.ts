import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { PublicAccessCookie } from '../public-access-cookie.enum';

export const CoordinatorAccessToken = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<Request>();

    const token = request.cookies?.[PublicAccessCookie.Coordinator] as
      string | undefined;

    if (!token) {
      throw new UnauthorizedException('Coordinator session is required');
    }

    return token;
  },
);
