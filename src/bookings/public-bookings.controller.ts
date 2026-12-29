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
  GuestLinkTokenResponseDto,
  ReleaseRegistrationResponseDto,
  RevokeAccessResponseDto,
} from './dto/coordinator.dto';
import {
  GuestBookingContextResponseDto,
  GuestRegistrationResponseDto,
  GuestSubmissionResponseDto,
} from './dto/guest-response.dto';
import {
  CoordinatorGuestSubmissionDto,
  GuestDto,
  NewGuestSubmissionDto,
} from './dto/guest.dto';
import { LeadGuestResponseDto } from './dto/lead-guest.dto';
import { CoordinatorAccessToken, GuestLinkToken } from './public-access';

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
   * Every call creates a new guest link token. The previous link stops
   * adding guests; registrations already submitted are kept.
   */
  @Post('coordinator/guest-link')
  @HttpCode(HttpStatus.OK)
  async generateGuestLink(
    @CoordinatorAccessToken() coordinatorToken: string,
  ): Promise<GuestLinkTokenResponseDto> {
    return this.coordinatorService.generateGuestLink(coordinatorToken);
  }

  @Delete('coordinator/guest-link')
  @HttpCode(HttpStatus.OK)
  async revokeGuestLink(
    @CoordinatorAccessToken() coordinatorToken: string,
  ): Promise<RevokeAccessResponseDto> {
    return this.coordinatorService.revokeGuestLink(coordinatorToken);
  }

  /**
   * The lead guest, who is the coordinator: always readable in full, since
   * guests never write it.
   */
  @Get('coordinator/lead-guest')
  async getCoordinatorLeadGuest(
    @CoordinatorAccessToken() coordinatorToken: string,
  ): Promise<LeadGuestResponseDto> {
    return this.coordinatorService.getLeadGuest(coordinatorToken);
  }

  /**
   * Fills or corrects the lead guest's registration. The surname and given
   * names written rename the lead guest.
   */
  @Put('coordinator/lead-guest')
  async updateCoordinatorLeadGuest(
    @CoordinatorAccessToken() coordinatorToken: string,
    @Body() dto: GuestDto,
  ): Promise<LeadGuestResponseDto> {
    return this.coordinatorService.writeLeadGuest(coordinatorToken, dto);
  }

  /**
   * Adds a guest registration for a guest who can't use the guest link, up
   * to the guest count. A full booking is a 409 with code `BOOKING_FULL`; a
   * document already in the booking is a 409 with `DUPLICATE_DOCUMENT`.
   */
  @Post('coordinator/guests')
  @HttpCode(HttpStatus.CREATED)
  async addCoordinatorGuestRegistration(
    @CoordinatorAccessToken() coordinatorToken: string,
    @Body() dto: NewGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    return this.coordinatorService.addGuestRegistration(coordinatorToken, dto);
  }

  /**
   * Only for registrations the coordinator may see: written by the
   * coordinator or the host. A guest-written one is a 404.
   */
  @Get('coordinator/guests/:guestId/registration')
  async getCoordinatorGuestRegistration(
    @CoordinatorAccessToken() coordinatorToken: string,
    @Param('guestId') guestId: string,
  ): Promise<GuestRegistrationResponseDto> {
    return this.coordinatorService.getGuestRegistration(
      coordinatorToken,
      guestId,
    );
  }

  /**
   * Corrects a guest registration. Writing over guest-written details needs
   * `replaceGuestDetails`, and discards them unseen.
   */
  @Put('coordinator/guests/:guestId/registration')
  async updateCoordinatorGuestRegistration(
    @CoordinatorAccessToken() coordinatorToken: string,
    @Param('guestId') guestId: string,
    @Body() dto: CoordinatorGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    return this.coordinatorService.correctGuestRegistration(
      coordinatorToken,
      guestId,
      dto,
    );
  }

  /**
   * Releases a guest registration: removes it, discarding its details
   * unseen, and frees its place. An unknown one is a 404.
   */
  @Delete('coordinator/guests/:guestId/registration')
  @HttpCode(HttpStatus.OK)
  async releaseCoordinatorGuestRegistration(
    @CoordinatorAccessToken() coordinatorToken: string,
    @Param('guestId') guestId: string,
  ): Promise<ReleaseRegistrationResponseDto> {
    return this.coordinatorService.releaseGuestRegistration(
      coordinatorToken,
      guestId,
    );
  }

  /**
   * Guest link cookie required. The booking basics and whether a guest can
   * still be added; never any registration, not even one this browser
   * submitted.
   */
  @Get('guest/booking')
  async getGuestBooking(
    @GuestLinkToken() guestLinkToken: string,
  ): Promise<GuestBookingContextResponseDto> {
    return this.guestService.getBookingContext(guestLinkToken);
  }

  /**
   * Adds a guest registration, up to the guest count. The guest can't read
   * it back or correct it. A full booking is a 409 with code `BOOKING_FULL`;
   * a document already in the booking is a 409 with `DUPLICATE_DOCUMENT`.
   */
  @Post('guest/registrations')
  @HttpCode(HttpStatus.CREATED)
  async addGuestRegistration(
    @GuestLinkToken() guestLinkToken: string,
    @Body() dto: NewGuestSubmissionDto,
  ): Promise<GuestSubmissionResponseDto> {
    return this.guestService.submitRegistration(guestLinkToken, dto);
  }
}
