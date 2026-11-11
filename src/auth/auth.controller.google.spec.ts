import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';
import type { AuthCookieOptionsProvider } from './auth-cookie-options.provider';
import type { HostsService } from '../hosts/hosts.service';
import type { GoogleAuthService } from './google/google-auth.service';

describe('AuthController.googleCallback', () => {
  it('logs only a reason code and error name, and redirects to the failure page', async () => {
    const secretEmail = 'victim@example.com';
    class DuplicateKeyError extends Error {
      constructor() {
        super(`E11000 duplicate key { email: "${secretEmail}" }`);
        this.name = 'MongoServerError';
      }
    }
    const googleAuthService = {
      complete: jest.fn().mockRejectedValue(new DuplicateKeyError()),
    } as unknown as GoogleAuthService;
    const cookieOptions = {
      getGoogleStateClearOptions: () => ({}),
    } as unknown as AuthCookieOptionsProvider;
    const controller = new AuthController(
      {} as AuthService,
      cookieOptions,
      {} as HostsService,
      googleAuthService,
    );
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const cookie = jest.fn();
    const redirect = jest.fn();
    const response = {
      clearCookie: jest.fn(),
      cookie,
      redirect,
    } as unknown as Response;

    await controller.googleCallback(
      'code',
      'state',
      undefined,
      { cookies: {} } as Request,
      response,
    );

    expect(redirect).toHaveBeenCalledWith(302, '/signin?error=google');
    expect(cookie).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const logged = String(warn.mock.calls[0][0]);
    expect(logged).toContain('unexpected_error');
    expect(logged).toContain('MongoServerError');
    expect(logged).not.toContain(secretEmail);
    expect(logged).not.toContain('E11000');
    warn.mockRestore();
  });
});
