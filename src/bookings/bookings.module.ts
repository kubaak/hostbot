import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BookingsController } from './bookings.controller';
import { PublicBookingsController } from './public-bookings.controller';
import { PublicAccessSessionsController } from './public-access-sessions.controller';
import { Booking, BookingSchema } from './schemas/booking.schema';
import { AccommodationsModule } from '../accommodations/accommodations.module';
import { PublicAccessCookieService } from './public-access/public-access-cookie.service';
import { BookingRepository } from './repositories/booking.repository';
import { BookingMapper } from './mappers/booking.mapper';
import { BookingAccessService } from './services/booking-access.service';
import { GuestSlotService } from './services/guest-slot.service';
import { HostBookingService } from './services/host-booking.service';
import { CoordinatorBookingService } from './services/coordinator-booking.service';
import { GuestRegistrationService } from './services/guest-registration.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: Booking.name,
        schema: BookingSchema,
      },
    ]),
    AccommodationsModule,
    NotificationsModule,
  ],
  controllers: [
    BookingsController,
    PublicAccessSessionsController,
    PublicBookingsController,
  ],
  providers: [
    BookingRepository,
    BookingMapper,
    BookingAccessService,
    GuestSlotService,
    HostBookingService,
    CoordinatorBookingService,
    GuestRegistrationService,
    PublicAccessCookieService,
  ],
})
export class BookingsModule {}
