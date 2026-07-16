import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthenticatedHost } from '../interfaces/authenticated-host.interface';

export const CurrentHostId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<{
      user?: AuthenticatedHost;
    }>();

    if (!request.user) {
      throw new UnauthorizedException();
    }

    return request.user.hostId;
  },
);
