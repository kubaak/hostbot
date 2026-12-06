import { Resend } from 'resend';
import { EmailMessage, EmailSender } from './email-sender';

/**
 * Thin wrapper over the Resend SDK. Contains no policy decisions and is never
 * called from tests.
 */
export class ResendEmailSender extends EmailSender {
  private readonly resend: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    super();
    this.resend = new Resend(apiKey);
  }

  async send(message: EmailMessage): Promise<void> {
    const { error } = await this.resend.emails.send({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });

    if (error) {
      // The SDK reports API failures in the result instead of throwing.
      throw new ResendSendError(error.name);
    }
  }
}

/** Carries the Resend error code only; the message may echo the recipient. */
export class ResendSendError extends Error {
  constructor(code: string) {
    super(`Resend rejected the email: ${code}`);
    this.name = 'ResendSendError';
  }
}
