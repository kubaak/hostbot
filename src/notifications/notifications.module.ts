import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HostsModule } from '../hosts/hosts.module';
import { EmailSender } from './email-sender';
import { GuestRegistrationNotifier } from './guest-registration-notifier';
import { NoopEmailSender } from './noop-email-sender';
import { ResendEmailSender } from './resend-email-sender';

@Module({
  imports: [HostsModule],
  providers: [
    {
      provide: EmailSender,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): EmailSender => {
        // ConfigService falls back to process.env, which may hold
        // whitespace-only values that validation treated as unset.
        const read = (key: string): string | undefined =>
          configService.get<string>(key)?.trim() || undefined;
        const apiKey = read('RESEND_API_KEY');
        const from = read('EMAIL_FROM');

        return apiKey && from
          ? new ResendEmailSender(apiKey, from)
          : new NoopEmailSender();
      },
    },
    GuestRegistrationNotifier,
  ],
  exports: [GuestRegistrationNotifier],
})
export class NotificationsModule {}
