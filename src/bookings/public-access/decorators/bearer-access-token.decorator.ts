import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

export const BearerAccessToken = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.headers.authorization;

    const match = authorization?.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1];

    if (!token) {
      throw new UnauthorizedException('Bearer access token is required');
    }

    return token;
  },
);
