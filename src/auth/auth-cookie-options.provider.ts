import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions } from 'express';
import { NodeEnvironment } from '../config/node-environment.enum';
import {
  GOOGLE_STATE_COOKIE_PATH,
  GOOGLE_STATE_TTL_SECONDS,
} from './auth.constants';
import { ConfigKey } from '../config/config-key.constants';

@Injectable()
export class AuthCookieOptionsProvider {
  private readonly secure: boolean;
  private readonly maxAge: number;

  constructor(configService: ConfigService) {
    this.secure =
      configService.getOrThrow<NodeEnvironment>(ConfigKey.NodeEnvironment) ===
      NodeEnvironment.Production;

    this.maxAge =
      configService.getOrThrow<number>(ConfigKey.JwtExpiresInSeconds) * 1000;
  }

  getSetOptions(): CookieOptions {
    return {
      ...this.getBaseOptions(),
      maxAge: this.maxAge,
    };
  }

  getClearOptions(): CookieOptions {
    return this.getBaseOptions();
  }

  /** Short-lived, path-scoped cookie carrying the Google OAuth state. */
  getGoogleStateSetOptions(): CookieOptions {
    return {
      ...this.getGoogleStateClearOptions(),
      maxAge: GOOGLE_STATE_TTL_SECONDS * 1000,
    };
  }

  getGoogleStateClearOptions(): CookieOptions {
    return { ...this.getBaseOptions(), path: GOOGLE_STATE_COOKIE_PATH };
  }

  private getBaseOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'lax',
      path: '/',
    };
  }
}
