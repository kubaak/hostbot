import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { HostBookingService } from './services/host-booking.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdateBookingDto } from './dto/update-booking.dto';
import { GuestDto, NewGuestSubmissionDto } from './dto/guest.dto';
import {
  BookingDetailResponseDto,
  BookingResponseDto,
  CreateBookingResponseDto,
} from './dto/booking-response.dto';
import { GuestRegistrationResponseDto } from './dto/guest-response.dto';
import { LeadGuestResponseDto } from './dto/lead-guest.dto';
import {
  GuestLinkTokenResponseDto,
  RegenerateCoordinatorTokenResponseDto,
  ReleaseRegistrationResponseDto,
  RevokeAccessResponseDto,
} from './dto/coordinator.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentHostId } from '../auth/decorators/current-host.decorator';

@ApiTags('Bookings')
@ApiCookieAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class BookingsController {
  constructor(private readonly hostBookingService: HostBookingService) {}

  @Post('accommodations/:accommodationId/bookings')
  @HttpCode(HttpStatus.CREATED)
  async createBooking(
    @CurrentHostId() hostId: string,
    @Param('accommodationId') accommodationId: string,
    @Body() dto: CreateBookingDto,
  ): Promise<CreateBookingResponseDto> {
    return this.hostBookingService.createBooking(hostId, accommodationId, dto);
  }

  @Get('bookings')
  async listBookings(
    @CurrentHostId() hostId: string,
  ): Promise<BookingResponseDto[]> {
    return this.hostBookingService.listBookings(hostId);
  }

  @Get('bookings/:bookingId')
  async getBooking(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<BookingDetailResponseDto> {
    return this.hostBookingService.getBookingById(hostId, bookingId);
  }

  @Patch('bookings/:bookingId')
  async updateBooking(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Body() dto: UpdateBookingDto,
  ): Promise<BookingDetailResponseDto> {
    return this.hostBookingService.updateBooking(hostId, bookingId, dto);
  }

  @Get('bookings/:bookingId/lead-guest')
  async getLeadGuest(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<LeadGuestResponseDto> {
    return this.hostBookingService.getLeadGuest(hostId, bookingId);
  }

  /**
   * Fills or corrects the lead guest's registration. The surname and given
   * names written rename the lead guest.
   */
  @Put('bookings/:bookingId/lead-guest')
  async updateLeadGuest(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Body() dto: GuestDto,
  ): Promise<LeadGuestResponseDto> {
    return this.hostBookingService.updateLeadGuest(hostId, bookingId, dto);
  }

  @Get('bookings/:bookingId/guests/:guestId')
  async getGuestRegistration(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Param('guestId') guestId: string,
  ): Promise<GuestRegistrationResponseDto> {
    return this.hostBookingService.getGuestRegistration(
      hostId,
      bookingId,
      guestId,
    );
  }

  /**
   * Adds a guest registration, up to the guest count. A full booking is a
   * 409 with code `BOOKING_FULL`; a document already in the booking is a
   * 409 with `DUPLICATE_DOCUMENT`.
   */
  @Post('bookings/:bookingId/guests')
  @HttpCode(HttpStatus.CREATED)
  async addGuestRegistration(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Body() dto: NewGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    return this.hostBookingService.addGuestRegistration(hostId, bookingId, dto);
  }

  /** Corrects a guest registration; the author stays. */
  @Put('bookings/:bookingId/guests/:guestId')
  async correctGuestRegistration(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Param('guestId') guestId: string,
    @Body() dto: GuestDto,
  ): Promise<GuestRegistrationResponseDto> {
    return this.hostBookingService.correctGuestRegistration(
      hostId,
      bookingId,
      guestId,
      dto,
    );
  }

  /**
   * Releases a guest registration: removes it with its details and frees
   * its place for another submission.
   */
  @Delete('bookings/:bookingId/guests/:guestId/registration')
  @HttpCode(HttpStatus.OK)
  async releaseGuestRegistration(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Param('guestId') guestId: string,
  ): Promise<ReleaseRegistrationResponseDto> {
    return this.hostBookingService.releaseGuestRegistration(
      hostId,
      bookingId,
      guestId,
    );
  }

  /**
   * Every call creates a new guest link token. The previous link stops
   * adding guests; registrations already submitted are kept.
   */
  @Post('bookings/:bookingId/guest-link')
  @HttpCode(HttpStatus.OK)
  async generateGuestLink(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<GuestLinkTokenResponseDto> {
    return this.hostBookingService.generateGuestLink(hostId, bookingId);
  }

  @Delete('bookings/:bookingId/guest-link')
  @HttpCode(HttpStatus.OK)
  async revokeGuestLink(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<RevokeAccessResponseDto> {
    return this.hostBookingService.revokeGuestLink(hostId, bookingId);
  }

  @Post('bookings/:bookingId/regenerate-coordinator-token')
  @HttpCode(HttpStatus.OK)
  async regenerateCoordinatorToken(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<RegenerateCoordinatorTokenResponseDto> {
    return this.hostBookingService.regenerateCoordinatorToken(
      hostId,
      bookingId,
    );
  }

  @Delete('bookings/:bookingId/coordinator-access')
  @HttpCode(HttpStatus.OK)
  async revokeCoordinatorAccess(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<RevokeAccessResponseDto> {
    return this.hostBookingService.revokeCoordinatorAccess(hostId, bookingId);
  }
}
