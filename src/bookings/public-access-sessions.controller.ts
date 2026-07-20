import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { CoordinatorBookingService } from './services/coordinator-booking.service';
import { GuestRegistrationService } from './services/guest-registration.service';
import { PublicAccessCookieService } from './public-access/public-access-cookie.service';
import { BearerAccessToken } from './public-access/decorators/bearer-access-token.decorator';

@ApiTags('Public access sessions')
@Controller('public/sessions')
export class PublicAccessSessionsController {
  constructor(
    private readonly coordinatorService: CoordinatorBookingService,
    private readonly guestService: GuestRegistrationService,
    private readonly cookieService: PublicAccessCookieService,
  ) {}

  @Post('coordinator')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('public-access')
  @ApiOperation({
    summary: 'Create coordinator access session',
    description:
      'Validates a coordinator bearer token and stores it in an HttpOnly access cookie.',
  })
  @ApiNoContentResponse({
    description: 'Coordinator access session was created successfully.',
  })
  @ApiBadRequestResponse({
    description: 'The Authorization header is missing or malformed.',
  })
  @ApiUnauthorizedResponse({
    description:
      'The coordinator access token is invalid, expired, or revoked.',
  })
  async createCoordinatorSession(
    @BearerAccessToken() rawToken: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const expiresAt = await this.coordinatorService.validateToken(rawToken);

    this.cookieService.setCoordinatorAccess(response, rawToken, expiresAt);
  }

  @Delete('coordinator')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Clear coordinator access session',
    description: 'Clears the coordinator access cookie.',
  })
  @ApiNoContentResponse({
    description: 'Coordinator access session was cleared successfully.',
  })
  clearCoordinatorSession(
    @Res({ passthrough: true }) response: Response,
  ): void {
    this.cookieService.clearCoordinatorAccess(response);
  }

  @Post('guest')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('public-access')
  @ApiOperation({
    summary: 'Create guest access session',
    description:
      'Validates a guest bearer token and stores it in an HttpOnly access cookie.',
  })
  @ApiNoContentResponse({
    description: 'Guest access session was created successfully.',
  })
  @ApiBadRequestResponse({
    description: 'The Authorization header is missing or malformed.',
  })
  @ApiUnauthorizedResponse({
    description: 'The guest access token is invalid, expired, or revoked.',
  })
  async createGuestSession(
    @BearerAccessToken() rawToken: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const expiresAt = await this.guestService.validateToken(rawToken);

    this.cookieService.setGuestAccess(response, rawToken, expiresAt);
  }

  @Delete('guest')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Clear guest access session',
    description: 'Clears the guest access cookie.',
  })
  @ApiNoContentResponse({
    description: 'Guest access session was cleared successfully.',
  })
  clearGuestSession(@Res({ passthrough: true }) response: Response): void {
    this.cookieService.clearGuestAccess(response);
  }
}
