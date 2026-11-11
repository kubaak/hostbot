import { createHash, createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { HostsService } from '../../hosts/hosts.service';
import type { HostDocument } from '../../hosts/schemas/host.schema';
import { AuthService } from '../auth.service';
import {
  GOOGLE_STATE_AUDIENCE,
  GOOGLE_STATE_PURPOSE,
  GOOGLE_STATE_SECRET_LABEL,
} from '../auth.constants';
import { GoogleAuthService } from './google-auth.service';
import { GoogleOAuthClient, GoogleIdentity } from './google-oauth.client';

const SECRET = 'unit-test-secret-that-is-long-enough-for-hs256';
const STATE_SECRET = createHmac('sha256', SECRET)
  .update(GOOGLE_STATE_SECRET_LABEL)
  .digest('hex');

describe('GoogleAuthService', () => {
  let service: GoogleAuthService;
  let jwtService: JwtService;
  let googleClient: {
    isConfigured: jest.Mock;
    buildAuthorizationUrl: jest.Mock;
    exchangeCode: jest.Mock;
  };
  let hostsService: { findOrCreateFromGoogle: jest.Mock };
  let authService: { issueSession: jest.Mock };
  const host = { _id: new Types.ObjectId() } as unknown as HostDocument;

  const identity = (
    overrides: Partial<GoogleIdentity> = {},
  ): GoogleIdentity => ({
    sub: 'google-sub-1',
    email: 'Host@Example.com',
    emailVerified: true,
    name: 'Host',
    nonce: 'NONCE',
    ...overrides,
  });

  async function start(returnTo: unknown = '/app/bookings?x=1') {
    const result = await service.start(returnTo);
    if (!result.configured) throw new Error('expected configured');
    const claims = jwtService.decode<{ state: string; nonce: string }>(
      result.stateCookie,
    );
    return { ...result, state: claims.state, nonce: claims.nonce };
  }

  beforeEach(async () => {
    googleClient = {
      isConfigured: jest.fn().mockReturnValue(true),
      buildAuthorizationUrl: jest
        .fn()
        .mockReturnValue('https://accounts.google.com/x'),
      exchangeCode: jest.fn(),
    };
    hostsService = {
      findOrCreateFromGoogle: jest
        .fn()
        .mockResolvedValue({ status: 'ok', host }),
    };
    authService = {
      issueSession: jest.fn().mockResolvedValue({ accessToken: 'session-jwt' }),
    };

    const module = await Test.createTestingModule({
      providers: [
        GoogleAuthService,
        { provide: GoogleOAuthClient, useValue: googleClient },
        { provide: HostsService, useValue: hostsService },
        { provide: AuthService, useValue: authService },
        { provide: JwtService, useValue: new JwtService({ secret: SECRET }) },
        {
          provide: ConfigService,
          useValue: { getOrThrow: jest.fn().mockReturnValue(SECRET) },
        },
      ],
    }).compile();

    service = module.get(GoogleAuthService);
    jwtService = module.get(JwtService);
  });

  describe('start', () => {
    it('reports unconfigured without building a URL', async () => {
      googleClient.isConfigured.mockReturnValue(false);

      await expect(service.start('/app')).resolves.toEqual({
        configured: false,
      });
      expect(googleClient.buildAuthorizationUrl).not.toHaveBeenCalled();
    });

    it('passes state, nonce and the S256 challenge of the stored verifier', async () => {
      const result = await start();
      const claims = jwtService.decode<{
        verifier: string;
        returnTo: string;
        aud: string;
      }>(result.stateCookie);

      expect(googleClient.buildAuthorizationUrl).toHaveBeenCalledWith({
        state: result.state,
        nonce: result.nonce,
        codeChallenge: createHash('sha256')
          .update(claims.verifier)
          .digest('base64url'),
      });
      expect(claims.returnTo).toBe('/app/bookings?x=1');
      expect(claims.aud).toBeDefined();
    });

    it('sanitizes returnTo into the cookie', async () => {
      const result = await start('//evil.com');

      expect(
        jwtService.decode<{ returnTo: string }>(result.stateCookie).returnTo,
      ).toBe('/app');
    });
  });

  describe('complete', () => {
    it('succeeds and returns the session token and returnTo', async () => {
      const s = await start();
      googleClient.exchangeCode.mockResolvedValue(identity({ nonce: s.nonce }));

      const result = await service.complete({
        code: 'code',
        state: s.state,
        stateCookie: s.stateCookie,
      });

      expect(result).toEqual({
        ok: true,
        accessToken: 'session-jwt',
        returnTo: '/app/bookings?x=1',
      });
      expect(hostsService.findOrCreateFromGoogle).toHaveBeenCalledWith({
        googleSub: 'google-sub-1',
        email: 'Host@Example.com',
        displayName: 'Host',
        emailAuthoritative: false,
      });
      expect(googleClient.exchangeCode).toHaveBeenCalledWith({
        code: 'code',
        codeVerifier: expect.any(String) as string,
      });
    });

    it('fails on state mismatch without calling Google', async () => {
      const s = await start();

      await expect(
        service.complete({
          code: 'code',
          state: 'other',
          stateCookie: s.stateCookie,
        }),
      ).resolves.toEqual({ ok: false, reason: 'state_mismatch' });
      expect(googleClient.exchangeCode).not.toHaveBeenCalled();
    });

    it('fails on a garbled state cookie', async () => {
      await expect(
        service.complete({ code: 'c', state: 's', stateCookie: 'garbage' }),
      ).resolves.toEqual({ ok: false, reason: 'invalid_state_cookie' });
    });

    it('fails on an expired state cookie', async () => {
      const s = await start();
      const claims = jwtService.decode<Record<string, unknown>>(s.stateCookie);
      delete claims.iat;
      delete claims.exp;
      const expired = await jwtService.signAsync(claims, {
        secret: STATE_SECRET,
        expiresIn: -10,
      });

      await expect(
        service.complete({ code: 'c', state: s.state, stateCookie: expired }),
      ).resolves.toEqual({ ok: false, reason: 'invalid_state_cookie' });
    });

    it('rejects a session JWT presented as the state cookie', async () => {
      const sessionJwt = await jwtService.signAsync({ sub: 'abc' });

      await expect(
        service.complete({ code: 'c', state: 's', stateCookie: sessionJwt }),
      ).resolves.toEqual({ ok: false, reason: 'invalid_state_cookie' });
    });

    it('rejects a state cookie signed with the session secret', async () => {
      const s = await start();
      const claims = jwtService.decode<Record<string, unknown>>(s.stateCookie);
      delete claims.iat;
      delete claims.exp;
      const forged = await jwtService.signAsync(claims, { expiresIn: 60 });

      await expect(
        service.complete({ code: 'c', state: s.state, stateCookie: forged }),
      ).resolves.toEqual({ ok: false, reason: 'invalid_state_cookie' });
    });

    it('signs the state cookie so it does not verify as a session token', async () => {
      const s = await start();

      await expect(jwtService.verifyAsync(s.stateCookie)).rejects.toBeDefined();
      await expect(
        jwtService.verifyAsync(s.stateCookie, { secret: STATE_SECRET }),
      ).resolves.toMatchObject({
        aud: GOOGLE_STATE_AUDIENCE,
        purpose: GOOGLE_STATE_PURPOSE,
      });
    });

    it('fails without a state cookie or params, and on provider error', async () => {
      await expect(
        service.complete({ code: 'c', state: 's' }),
      ).resolves.toEqual({ ok: false, reason: 'missing_state_cookie' });
      await expect(service.complete({ state: 's' })).resolves.toEqual({
        ok: false,
        reason: 'missing_params',
      });
      await expect(
        service.complete({ error: 'access_denied', code: 'c', state: 's' }),
      ).resolves.toEqual({ ok: false, reason: 'provider_error' });
    });

    it('fails when the token exchange throws', async () => {
      const s = await start();
      googleClient.exchangeCode.mockRejectedValue(new Error('invalid_grant'));

      await expect(
        service.complete({
          code: 'c',
          state: s.state,
          stateCookie: s.stateCookie,
        }),
      ).resolves.toEqual({ ok: false, reason: 'token_exchange_failed' });
    });

    it('fails on nonce mismatch or missing nonce', async () => {
      const s = await start();
      googleClient.exchangeCode.mockResolvedValue(identity({ nonce: 'wrong' }));
      const input = { code: 'c', state: s.state, stateCookie: s.stateCookie };

      await expect(service.complete(input)).resolves.toEqual({
        ok: false,
        reason: 'nonce_mismatch',
      });

      googleClient.exchangeCode.mockResolvedValue(
        identity({ nonce: undefined }),
      );
      await expect(service.complete(input)).resolves.toEqual({
        ok: false,
        reason: 'nonce_mismatch',
      });
      expect(hostsService.findOrCreateFromGoogle).not.toHaveBeenCalled();
    });

    it('fails on unverified or missing email', async () => {
      const s = await start();
      const input = { code: 'c', state: s.state, stateCookie: s.stateCookie };

      googleClient.exchangeCode.mockResolvedValue(
        identity({ nonce: s.nonce, emailVerified: false }),
      );
      await expect(service.complete(input)).resolves.toEqual({
        ok: false,
        reason: 'email_not_verified',
      });

      googleClient.exchangeCode.mockResolvedValue(
        identity({ nonce: s.nonce, email: undefined }),
      );
      await expect(service.complete(input)).resolves.toEqual({
        ok: false,
        reason: 'missing_email',
      });
      expect(hostsService.findOrCreateFromGoogle).not.toHaveBeenCalled();
    });

    it.each([
      ['alice@gmail.com', undefined, true],
      ['alice@GoogleMail.com', undefined, true],
      ['alice@corp.example', undefined, false],
      ['alice@corp.example', 'corp.example', true],
      ['alice@Corp.Example', 'CORP.example', true],
      ['alice@corp.example', 'other.example', false],
      ['alice@sub.corp.example', 'corp.example', false],
    ])('marks %s (hd %s) authoritative=%s', async (email, hd, expected) => {
      const s = await start();
      googleClient.exchangeCode.mockResolvedValue(
        identity({ nonce: s.nonce, email, hd }),
      );

      await service.complete({
        code: 'c',
        state: s.state,
        stateCookie: s.stateCookie,
      });

      expect(hostsService.findOrCreateFromGoogle).toHaveBeenCalledWith(
        expect.objectContaining({ emailAuthoritative: expected }),
      );
    });

    it('fails with email_not_authoritative when the host layer refuses to link', async () => {
      const s = await start();
      googleClient.exchangeCode.mockResolvedValue(identity({ nonce: s.nonce }));
      hostsService.findOrCreateFromGoogle.mockResolvedValue({
        status: 'email_not_authoritative',
      });

      await expect(
        service.complete({
          code: 'c',
          state: s.state,
          stateCookie: s.stateCookie,
        }),
      ).resolves.toEqual({ ok: false, reason: 'email_not_authoritative' });
      expect(authService.issueSession).not.toHaveBeenCalled();
    });

    it.each(['inactive', 'conflict'])(
      'fails when the host resolution is %s',
      async (status) => {
        const s = await start();
        googleClient.exchangeCode.mockResolvedValue(
          identity({ nonce: s.nonce }),
        );
        hostsService.findOrCreateFromGoogle.mockResolvedValue({ status });

        await expect(
          service.complete({
            code: 'c',
            state: s.state,
            stateCookie: s.stateCookie,
          }),
        ).resolves.toEqual({ ok: false, reason: `host_${status}` });
        expect(authService.issueSession).not.toHaveBeenCalled();
      },
    );
  });
});
