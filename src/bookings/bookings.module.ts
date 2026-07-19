import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BookingsController } from './bookings.controller';
import { PublicBookingsController } from './public-bookings.controller';
import { PublicAccessSessionsController } from './public-access-sessions.controller';
import { BookingsService } from './bookings.service';
import { Booking, BookingSchema } from './schemas/booking.schema';
import { AccommodationsModule } from '../accommodations/accommodations.module';
import { PublicAccessCookieService } from './public-access/public-access-cookie.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: Booking.name,
        schema: BookingSchema,
      },
    ]),
    AccommodationsModule,
  ],
  controllers: [
    BookingsController,
    PublicAccessSessionsController,
    PublicBookingsController,
  ],
  providers: [BookingsService, PublicAccessCookieService],
  exports: [BookingsService],
})
export class BookingsModule {}
