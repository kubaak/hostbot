import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';

import { CoordinatorBookingService } from './services/coordinator-booking.service';
import { GuestRegistrationService } from './services/guest-registration.service';
import { PublicAccessCookieService } from './public-access/public-access-cookie.service';
import { BearerAccessToken } from './public-access/decorators/bearer-access-token.decorator';
import { GuestSessionResponseDto } from './dto/guest-response.dto';
import { CoordinatorSessionResponseDto } from './dto/coordinator.dto';

@ApiTags('Public access sessions')
@ApiTooManyRequestsResponse({
  description: 'Too many requests',
})
@UseGuards(ThrottlerGuard)
@Controller('public/sessions')
export class PublicAccessSessionsController {
  constructor(
    private readonly coordinatorService: CoordinatorBookingService,
    private readonly guestService: GuestRegistrationService,
    private readonly cookieService: PublicAccessCookieService,
  ) {}

  @Post('coordinator')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('public-access')
  @ApiOperation({
    summary: 'Create coordinator access session',
    description:
      'Validates a coordinator bearer token and stores it in an HttpOnly access cookie.',
  })
  @ApiOkResponse({
    description: 'Coordinator access session was created successfully.',
    type: CoordinatorSessionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'The Authorization header is missing or malformed.',
  })
  @ApiNotFoundResponse({
    description:
      'The coordinator access token is invalid, expired, or revoked, or the booking is closed.',
  })
  async createCoordinatorSession(
    @BearerAccessToken() rawToken: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CoordinatorSessionResponseDto> {
    const { bookingId, expiresAt } =
      await this.coordinatorService.validateToken(rawToken);

    this.cookieService.setCoordinatorAccess(response, rawToken, expiresAt);
    return { bookingId };
  }

  // Clearing a cookie does no work worth limiting, and a 429 here would leave
  // the session open on a shared device.
  @Delete('coordinator')
  @SkipThrottle()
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
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('public-access')
  @ApiOperation({
    summary: 'Create guest access session',
    description:
      'Validates the booking’s guest link token and stores it in an HttpOnly cookie.',
  })
  @ApiOkResponse({
    description: 'Guest access session was created successfully.',
    type: GuestSessionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'The Authorization header is missing or malformed.',
  })
  @ApiNotFoundResponse({
    description:
      'The guest link token is invalid, expired, or revoked, or the booking is closed.',
  })
  async createGuestSession(
    @BearerAccessToken() rawToken: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<GuestSessionResponseDto> {
    const { bookingId, expiresAt } =
      await this.guestService.validateGuestLink(rawToken);

    this.cookieService.setGuestAccess(response, rawToken, expiresAt);
    return { bookingId };
  }

  @Delete('guest')
  @SkipThrottle()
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
