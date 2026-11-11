import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';

export interface GoogleIdentity {
  sub: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  nonce?: string;
  /** Hosted-domain claim: set when the account belongs to a Workspace domain. */
  hd?: string;
}

/**
 * Thin wrapper over google-auth-library so flow logic can be tested (and the
 * e2e app can run) without network access. Contains no policy decisions.
 */
@Injectable()
export class GoogleOAuthClient {
  private readonly clientId?: string;
  private readonly clientSecret?: string;
  private readonly redirectUri?: string;

  constructor(configService: ConfigService) {
    // ConfigService falls back to process.env, which may hold whitespace-only
    // values that validation treated as unset.
    const read = (key: string): string | undefined =>
      configService.get<string>(key)?.trim() || undefined;

    this.clientId = read('GOOGLE_CLIENT_ID');
    this.clientSecret = read('GOOGLE_CLIENT_SECRET');
    this.redirectUri = read('GOOGLE_REDIRECT_URI');
  }

  isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret && this.redirectUri);
  }

  buildAuthorizationUrl(params: {
    state: string;
    nonce: string;
    codeChallenge: string;
  }): string {
    return this.createClient().generateAuthUrl({
      scope: ['openid', 'email', 'profile'],
      state: params.state,
      nonce: params.nonce,
      prompt: 'select_account',
      code_challenge: params.codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
    });
  }

  /** Exchanges the code and verifies the ID token signature, audience and expiry. */
  async exchangeCode(params: {
    code: string;
    codeVerifier: string;
  }): Promise<GoogleIdentity> {
    const client = this.createClient();
    const { tokens } = await client.getToken({
      code: params.code,
      codeVerifier: params.codeVerifier,
    });

    if (!tokens.id_token) {
      throw new Error('Missing id_token');
    }

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.clientId,
    });
    const payload = ticket.getPayload();

    if (!payload?.sub) {
      throw new Error('Missing subject');
    }

    return {
      sub: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true,
      name: payload.name,
      nonce: payload.nonce,
      hd: payload.hd,
    };
  }

  private createClient(): OAuth2Client {
    return new OAuth2Client({
      clientId: this.clientId,
      clientSecret: this.clientSecret,
      redirectUri: this.redirectUri,
    });
  }
}
