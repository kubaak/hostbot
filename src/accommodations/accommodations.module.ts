import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccommodationsController } from './accommodations.controller';
import { AccommodationsService } from './accommodations.service';
import {
  Accommodation,
  AccommodationSchema,
} from './schemas/accommodation.schema';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: Accommodation.name,
        schema: AccommodationSchema,
      },
    ]),
    AuthModule,
  ],
  controllers: [AccommodationsController],
  providers: [AccommodationsService],
  exports: [AccommodationsService],
})
export class AccommodationsModule {}
