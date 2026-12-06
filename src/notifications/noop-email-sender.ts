import { Logger } from '@nestjs/common';
import { EmailMessage, EmailSender } from './email-sender';

/** Used when email is not configured: discards every email. */
export class NoopEmailSender extends EmailSender {
  constructor() {
    super();
    new Logger(NoopEmailSender.name).log(
      'Email is disabled: RESEND_API_KEY and EMAIL_FROM are not set',
    );
  }

  send(message: EmailMessage): Promise<void> {
    void message;
    return Promise.resolve();
  }
}
