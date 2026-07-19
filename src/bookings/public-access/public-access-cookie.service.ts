import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { PublicAccessCookie } from './public-access-cookie.enum';

@Injectable()
export class PublicAccessCookieService {
  private readonly secure: boolean;

  constructor(private readonly configService: ConfigService) {
    this.secure = this.configService.get<string>('NODE_ENV') === 'production';
  }

  setCoordinatorAccess(
    response: Response,
    rawToken: string,
    expiresAt: Date,
  ): void {
    response.cookie(
      PublicAccessCookie.Coordinator,
      rawToken,
      this.createOptions(expiresAt),
    );
  }

  setGuestAccess(response: Response, rawToken: string, expiresAt: Date): void {
    response.cookie(
      PublicAccessCookie.Guest,
      rawToken,
      this.createOptions(expiresAt),
    );
  }

  clearCoordinatorAccess(response: Response): void {
    response.clearCookie(
      PublicAccessCookie.Coordinator,
      this.createClearOptions(),
    );
  }

  clearGuestAccess(response: Response): void {
    response.clearCookie(PublicAccessCookie.Guest, this.createClearOptions());
  }

  private createOptions(expiresAt: Date): CookieOptions {
    return {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    };
  }

  private createClearOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'lax',
      path: '/',
    };
  }
}
