import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiTooManyRequestsResponse } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CoordinatorBookingService } from './services/coordinator-booking.service';
import { GuestRegistrationService } from './services/guest-registration.service';
import {
  CoordinatorBookingResponseDto,
  RegenerateGuestTokenResponseDto,
  RevokeAccessResponseDto,
} from './dto/coordinator.dto';
import {
  GuestRegistrationResponseDto,
  PublicGuestRegistrationResponseDto,
} from './dto/guest-response.dto';
import { PublicGuestSubmissionDto } from './dto/guest.dto';
import { CoordinatorAccessToken, GuestAccessToken } from './public-access';

@ApiTooManyRequestsResponse({
  description: 'Too many requests',
})
@UseGuards(ThrottlerGuard)
@Controller('public')
export class PublicBookingsController {
  constructor(
    private readonly coordinatorService: CoordinatorBookingService,
    private readonly guestService: GuestRegistrationService,
  ) {}

  /**
   * Coordinator cookie required.
   */
  @Get('coordinator/booking')
  async getCoordinatorBooking(
    @CoordinatorAccessToken() coordinatorToken: string,
  ): Promise<CoordinatorBookingResponseDto> {
    return this.coordinatorService.getBooking(coordinatorToken);
  }

  /**
   * Every call creates a new token and invalidates the previous guest link.
   */
  @Post('coordinator/guests/:guestId/token')
  @HttpCode(HttpStatus.OK)
  async generateGuestToken(
    @CoordinatorAccessToken() coordinatorToken: string,
    @Param('guestId') guestId: string,
  ): Promise<RegenerateGuestTokenResponseDto> {
    return this.coordinatorService.generateGuestToken(
      coordinatorToken,
      guestId,
    );
  }

  @Delete('coordinator/guests/:guestId/access')
  @HttpCode(HttpStatus.OK)
  async revokeGuestAccess(
    @CoordinatorAccessToken() coordinatorToken: string,
    @Param('guestId') guestId: string,
  ): Promise<RevokeAccessResponseDto> {
    return this.coordinatorService.revokeGuestAccess(coordinatorToken, guestId);
  }

  /**
   * Guest cookie required.
   */
  @Get('guest-registration')
  async getGuestRegistration(
    @GuestAccessToken() guestToken: string,
  ): Promise<PublicGuestRegistrationResponseDto> {
    return this.guestService.getRegistration(guestToken);
  }

  @Put('guest-registration')
  async updateGuestRegistration(
    @GuestAccessToken() guestToken: string,
    @Body() dto: PublicGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    return this.guestService.submitRegistration(guestToken, dto);
  }
}
