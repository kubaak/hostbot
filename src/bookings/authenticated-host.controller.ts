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
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdateBookingDto } from './dto/update-booking.dto';
import { GuestDto } from './dto/guest.dto';
import {
  BookingDetailResponseDto,
  BookingResponseDto,
  CreateBookingResponseDto,
} from './dto/booking-response.dto';
import { GuestRegistrationResponseDto } from './dto/guest-response.dto';
import {
  RegenerateCoordinatorTokenResponseDto,
  RegenerateGuestTokenResponseDto,
  RevokeAccessResponseDto,
} from './dto/coordinator.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentHostId } from '../auth/decorators/current-host.decorator';

@ApiTags('Bookings')
@ApiCookieAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Post('accommodations/:accommodationId/bookings')
  @HttpCode(HttpStatus.CREATED)
  async createBooking(
    @CurrentHostId() hostId: string,
    @Param('accommodationId') accommodationId: string,
    @Body() dto: CreateBookingDto,
  ): Promise<CreateBookingResponseDto> {
    return this.bookingsService.createBooking(hostId, accommodationId, dto);
  }

  @Get('bookings')
  async listBookings(
    @CurrentHostId() hostId: string,
  ): Promise<BookingResponseDto[]> {
    return this.bookingsService.listBookings(hostId);
  }

  @Get('bookings/:bookingId')
  async getBooking(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<BookingDetailResponseDto> {
    return this.bookingsService.getBookingById(hostId, bookingId);
  }

  @Patch('bookings/:bookingId')
  async updateBooking(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Body() dto: UpdateBookingDto,
  ): Promise<BookingDetailResponseDto> {
    return this.bookingsService.updateBooking(hostId, bookingId, dto);
  }

  @Get('bookings/:bookingId/guests/:guestId')
  async getGuestRegistration(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Param('guestId') guestId: string,
  ): Promise<GuestRegistrationResponseDto> {
    return this.bookingsService.getGuestRegistrationByHost(
      hostId,
      bookingId,
      guestId,
    );
  }

  @Put('bookings/:bookingId/guests/:guestId')
  async updateGuestRegistration(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Param('guestId') guestId: string,
    @Body() dto: GuestDto,
  ): Promise<GuestRegistrationResponseDto> {
    return this.bookingsService.updateGuestRegistrationByHost(
      hostId,
      bookingId,
      guestId,
      dto,
    );
  }

  @Post('bookings/:bookingId/guests/:guestId/token')
  @HttpCode(HttpStatus.OK)
  async generateGuestToken(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Param('guestId') guestId: string,
  ): Promise<RegenerateGuestTokenResponseDto> {
    return this.bookingsService.generateGuestTokenByHost(
      hostId,
      bookingId,
      guestId,
    );
  }

  @Delete('bookings/:bookingId/guests/:guestId/access')
  @HttpCode(HttpStatus.OK)
  async revokeGuestAccess(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
    @Param('guestId') guestId: string,
  ): Promise<RevokeAccessResponseDto> {
    return this.bookingsService.revokeGuestAccessByHost(
      hostId,
      bookingId,
      guestId,
    );
  }

  @Post('bookings/:bookingId/regenerate-coordinator-token')
  @HttpCode(HttpStatus.OK)
  async regenerateCoordinatorToken(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<RegenerateCoordinatorTokenResponseDto> {
    return this.bookingsService.regenerateCoordinatorToken(hostId, bookingId);
  }

  @Delete('bookings/:bookingId/coordinator-access')
  @HttpCode(HttpStatus.OK)
  async revokeCoordinatorAccess(
    @CurrentHostId() hostId: string,
    @Param('bookingId') bookingId: string,
  ): Promise<RevokeAccessResponseDto> {
    return this.bookingsService.revokeCoordinatorAccess(hostId, bookingId);
  }
}
