import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { validateEnvironment } from './config/env.validation';
import { BookingsModule } from './bookings/bookings.module';
import { HostsModule } from './hosts/hosts.module';
import { AuthModule } from './auth/auth.module';
import { AccommodationsModule } from './accommodations/accommodations.module';
import { DEFAULT_RATE_LIMIT } from './common/throttling/rate-limit.constants';
import { HealthModule } from './health/health.module';

const nodeEnvironment = process.env.NODE_ENV ?? 'development';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: [
        `.env.${nodeEnvironment}.local`,
        `.env.${nodeEnvironment}`,
        '.env',
      ],
      validate: validateEnvironment,
    }),

    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const environment = configService.getOrThrow<string>('NODE_ENV');

        return {
          uri: configService.getOrThrow<string>('MONGODB_URI'),

          autoIndex: environment !== 'production',

          bufferCommands: false,
        };
      },
    }),

    ThrottlerModule.forRoot({
      throttlers: [DEFAULT_RATE_LIMIT],
    }),

    AuthModule,
    BookingsModule,
    HostsModule,
    AccommodationsModule,
    HealthModule,
  ],
})
export class AppModule {}
