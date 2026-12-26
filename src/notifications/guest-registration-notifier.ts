import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Types } from 'mongoose';
import { HostsService } from '../hosts/hosts.service';
import {
  type Booking,
  GuestRegistrationStatus,
} from '../bookings/schemas/booking.schema';
import type { GuestRegistrationWriteOutcome } from '../bookings/repositories/booking.repository';
import { EmailMessage, EmailSender } from './email-sender';

export interface GuestRegistrationNotification {
  /** The booking as it is after the write. */
  booking: Pick<
    Booking,
    | 'hostId'
    | 'accommodationName'
    | 'checkIn'
    | 'checkOut'
    | 'guestRegistrations'
  > & { _id: Types.ObjectId };
  guestId: Types.ObjectId;
  outcome: GuestRegistrationWriteOutcome;
  /** Who made the write: the guest through their link, or the coordinator. */
  writer: 'guest' | 'coordinator';
}

/**
 * Emails the host about a guest's or coordinator's submission or correction:
 * the guest registration notification. Best-effort: never throws, so callers can fire
 * and forget. The email carries no guest personal data.
 */
@Injectable()
export class GuestRegistrationNotifier {
  private readonly logger = new Logger(GuestRegistrationNotifier.name);
  private readonly publicWebUrl: string;

  constructor(
    private readonly emailSender: EmailSender,
    private readonly hostsService: HostsService,
    configService: ConfigService,
  ) {
    // Required by env validation whenever email is configured.
    this.publicWebUrl = (
      configService.get<string>('PUBLIC_WEB_URL') ?? ''
    ).replace(/\/+$/, '');
  }

  async notify(notification: GuestRegistrationNotification): Promise<void> {
    try {
      const host = await this.hostsService.findActiveById(
        notification.booking.hostId.toString(),
      );

      if (!host) return;

      await this.emailSender.send(this.buildEmail(host.email, notification));
    } catch (error) {
      // Reason code and error name only: never tokens, guest data or the
      // host's email address.
      this.logger.error(
        `guest_registration_notification_failed bookingId=${notification.booking._id.toString()} error=${
          error instanceof Error ? error.name : typeof error
        }`,
      );
    }
  }

  private buildEmail(
    to: string,
    { booking, guestId, outcome, writer }: GuestRegistrationNotification,
  ): EmailMessage {
    const isSubmission = outcome === 'submission';
    const registrations = booking.guestRegistrations;
    const position =
      registrations.findIndex((registration) =>
        registration._id.equals(guestId),
      ) + 1;
    const submitted = registrations.filter(
      (registration) =>
        registration.status === GuestRegistrationStatus.Submitted,
    ).length;
    const stay = `${booking.accommodationName}, ${booking.checkIn}–${booking.checkOut}`;
    const action = isSubmission ? 'submitted' : 'corrected';
    const totals = `(${submitted} of ${registrations.length} submitted in total)`;
    const sentence =
      writer === 'coordinator'
        ? `The coordinator has ${action} the registration of guest ${position} of ${registrations.length} ${totals}`
        : `Guest ${position} of ${registrations.length} has ${action} their registration ${totals}`;
    const link = `${this.publicWebUrl}/app/bookings/${booking._id.toString()}`;

    return {
      to,
      subject: isSubmission
        ? `Guest registered for ${stay}`
        : `Guest registration corrected for ${stay}`,
      text: `${sentence}\n\nOpen the booking: ${link}\n`,
      html: `<p>${escapeHtml(sentence)}</p>\n<p><a href="${escapeHtml(link)}">Open the booking</a></p>\n`,
    };
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
