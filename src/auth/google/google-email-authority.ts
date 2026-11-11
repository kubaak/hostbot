const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

/**
 * True when Google is authoritative for the address: it is a consumer Gmail
 * address, or the ID token's hosted-domain (`hd`) claim equals the email's
 * domain. Only then may a Google identity take over an existing host by email;
 * otherwise a verified address at a domain Google does not control (for example
 * a Google account created with a third-party email) could claim the host.
 */
export function isEmailAuthoritative(email: string, hd?: string): boolean {
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf('@');

  if (at < 1) {
    return false;
  }

  const domain = normalized.slice(at + 1);

  if (GMAIL_DOMAINS.has(domain)) {
    return true;
  }

  return (
    typeof hd === 'string' &&
    hd.trim() !== '' &&
    hd.trim().toLowerCase() === domain
  );
}
