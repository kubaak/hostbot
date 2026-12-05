export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends one email. The test seam for notifications: e2e tests replace it
 * through `createE2eApp({ emailSender })`. Also the Nest injection token.
 */
export abstract class EmailSender {
  abstract send(message: EmailMessage): Promise<void>;
}
