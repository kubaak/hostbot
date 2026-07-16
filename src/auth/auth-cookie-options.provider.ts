import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions } from 'express';
import { NodeEnvironment } from '../config/node-environment.enum';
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

  private getBaseOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'lax',
      path: '/',
    };
  }
}
