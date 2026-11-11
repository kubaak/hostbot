import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { HostsService } from '../../hosts/hosts.service';
import { AuthService } from '../auth.service';
import {
  GOOGLE_STATE_AUDIENCE,
  GOOGLE_STATE_PURPOSE,
  GOOGLE_STATE_SECRET_LABEL,
  GOOGLE_STATE_TTL_SECONDS,
} from '../auth.constants';
import { GoogleOAuthClient } from './google-oauth.client';
import type { GoogleIdentity } from './google-oauth.client';
import { isEmailAuthoritative } from './google-email-authority';
import { sanitizeReturnTo } from './google-return-to';

interface GoogleStatePayload {
  purpose: string;
  state: string;
  verifier: string;
  nonce: string;
  returnTo: string;
}

export type GoogleStartResult =
  | { configured: false }
  | { configured: true; authorizationUrl: string; stateCookie: string };

export type GoogleCallbackResult =
  | { ok: true; accessToken: string; returnTo: string }
  | { ok: false; reason: string };

export interface GoogleCallbackInput {
  error?: unknown;
  code?: unknown;
  state?: unknown;
  stateCookie?: unknown;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);

  /** Distinct from the session secret so the two JWT kinds never cross-verify. */
  private readonly stateSecret: string;

  constructor(
    private readonly googleClient: GoogleOAuthClient,
    private readonly hostsService: HostsService,
    private readonly authService: AuthService,
    private readonly jwtService: JwtService,
    configService: ConfigService,
  ) {
    this.stateSecret = createHmac(
      'sha256',
      configService.getOrThrow<string>('JWT_SECRET'),
    )
      .update(GOOGLE_STATE_SECRET_LABEL)
      .digest('hex');
  }

  async start(returnTo: unknown): Promise<GoogleStartResult> {
    if (!this.googleClient.isConfigured()) {
      return { configured: false };
    }

    const state = randomToken();
    const verifier = randomToken(48);
    const nonce = randomToken();

    const payload: GoogleStatePayload = {
      purpose: GOOGLE_STATE_PURPOSE,
      state,
      verifier,
      nonce,
      returnTo: sanitizeReturnTo(returnTo),
    };

    const stateCookie = await this.jwtService.signAsync(payload, {
      secret: this.stateSecret,
      audience: GOOGLE_STATE_AUDIENCE,
      expiresIn: GOOGLE_STATE_TTL_SECONDS,
    });

    const codeChallenge = createHash('sha256')
      .update(verifier)
      .digest('base64url');

    return {
      configured: true,
      authorizationUrl: this.googleClient.buildAuthorizationUrl({
        state,
        nonce,
        codeChallenge,
      }),
      stateCookie,
    };
  }

  async complete(input: GoogleCallbackInput): Promise<GoogleCallbackResult> {
    const result = await this.tryComplete(input);

    if (!result.ok) {
      // Reason codes only: never log codes, state, tokens, emails or names.
      this.logger.warn(`Google sign-in failed: ${result.reason}`);
    }

    return result;
  }

  private async tryComplete(
    input: GoogleCallbackInput,
  ): Promise<GoogleCallbackResult> {
    if (!this.googleClient.isConfigured()) {
      return { ok: false, reason: 'not_configured' };
    }

    if (input.error !== undefined) {
      return { ok: false, reason: 'provider_error' };
    }

    if (!isNonEmptyString(input.code) || !isNonEmptyString(input.state)) {
      return { ok: false, reason: 'missing_params' };
    }

    if (!isNonEmptyString(input.stateCookie)) {
      return { ok: false, reason: 'missing_state_cookie' };
    }

    const stored = await this.readStateCookie(input.stateCookie);

    if (!stored) {
      return { ok: false, reason: 'invalid_state_cookie' };
    }

    if (!safeEqual(stored.state, input.state)) {
      return { ok: false, reason: 'state_mismatch' };
    }

    let identity: GoogleIdentity;
    try {
      identity = await this.googleClient.exchangeCode({
        code: input.code,
        codeVerifier: stored.verifier,
      });
    } catch {
      return { ok: false, reason: 'token_exchange_failed' };
    }

    if (
      !isNonEmptyString(identity.nonce) ||
      !safeEqual(stored.nonce, identity.nonce)
    ) {
      return { ok: false, reason: 'nonce_mismatch' };
    }

    if (!isNonEmptyString(identity.email)) {
      return { ok: false, reason: 'missing_email' };
    }

    if (identity.emailVerified !== true) {
      return { ok: false, reason: 'email_not_verified' };
    }

    const resolution = await this.hostsService.findOrCreateFromGoogle({
      googleSub: identity.sub,
      email: identity.email,
      displayName: identity.name,
      emailAuthoritative: isEmailAuthoritative(identity.email, identity.hd),
    });

    if (resolution.status === 'email_not_authoritative') {
      return { ok: false, reason: 'email_not_authoritative' };
    }

    if (resolution.status !== 'ok') {
      return { ok: false, reason: `host_${resolution.status}` };
    }

    const { accessToken } = await this.authService.issueSession(
      resolution.host,
    );

    return { ok: true, accessToken, returnTo: stored.returnTo };
  }

  private async readStateCookie(
    cookie: string,
  ): Promise<GoogleStatePayload | null> {
    try {
      const payload = await this.jwtService.verifyAsync<
        Partial<GoogleStatePayload>
      >(cookie, {
        secret: this.stateSecret,
        audience: GOOGLE_STATE_AUDIENCE,
      });

      if (
        payload.purpose !== GOOGLE_STATE_PURPOSE ||
        !isNonEmptyString(payload.state) ||
        !isNonEmptyString(payload.verifier) ||
        !isNonEmptyString(payload.nonce)
      ) {
        return null;
      }

      return {
        purpose: payload.purpose,
        state: payload.state,
        verifier: payload.verifier,
        nonce: payload.nonce,
        returnTo: sanitizeReturnTo(payload.returnTo),
      };
    } catch {
      return null;
    }
  }
}
