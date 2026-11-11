import {
  Body,
  Controller,
  Get,
  HttpCode,
  Logger,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiFoundResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { AuthCookieOptionsProvider } from './auth-cookie-options.provider';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentHostId } from './decorators/current-host.decorator';
import {
  AUTH_COOKIE_NAME,
  GOOGLE_COMPLETE_REDIRECT,
  GOOGLE_FAILURE_REDIRECT,
  GOOGLE_STATE_COOKIE_NAME,
} from './auth.constants';
import { GoogleAuthService } from './google/google-auth.service';
import { GoogleThrottleRedirectFilter } from './google/google-throttle-redirect.filter';
import type { GoogleCallbackResult } from './google/google-auth.service';

import { SignInResponseDto } from './dto/signin-response.dto';
import { HostResponseDto } from '../hosts/dto/host-response.dto';
import { HostsService } from '../hosts/hosts.service';
import { SignUpDto } from './dto/signup.dto';
import { SignInDto } from './dto/signin.dto';
import { AUTH_RATE_LIMIT } from '../common/throttling/rate-limit.constants';

@ApiTags('authentication')
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly authCookieOptionsProvider: AuthCookieOptionsProvider,
    private readonly hostsService: HostsService,
    private readonly googleAuthService: GoogleAuthService,
  ) {}

  @Post('signup')
  @UseGuards(ThrottlerGuard)
  @Throttle(AUTH_RATE_LIMIT)
  @ApiOperation({ summary: 'Register a new host' })
  @ApiCreatedResponse({
    description: 'Host registered successfully',
    type: HostResponseDto,
  })
  @ApiConflictResponse({
    description: 'A host with this email already exists',
  })
  @ApiTooManyRequestsResponse({
    description: 'Too many requests',
  })
  async signup(@Body() dto: SignUpDto): Promise<HostResponseDto> {
    return this.hostsService.signup(dto);
  }

  @Post('signin')
  @UseGuards(ThrottlerGuard)
  @Throttle(AUTH_RATE_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in a host' })
  @ApiOkResponse({
    description: 'Sign-in successful',
    type: SignInResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Invalid email or password',
  })
  @ApiTooManyRequestsResponse({
    description: 'Too many requests',
  })
  async signin(
    @Body() dto: SignInDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SignInResponseDto> {
    const result = await this.authService.signin(dto);

    response.cookie(
      AUTH_COOKIE_NAME,
      result.accessToken,
      this.authCookieOptionsProvider.getSetOptions(),
    );

    return {
      host: result.host,
    };
  }

  @Get('google')
  @UseGuards(ThrottlerGuard)
  @UseFilters(GoogleThrottleRedirectFilter)
  @Throttle(AUTH_RATE_LIMIT)
  @ApiOperation({ summary: 'Start Google sign-in (redirects to Google)' })
  @ApiQuery({
    name: 'returnTo',
    required: false,
    description: 'Same-origin relative path to open after sign-in',
  })
  @ApiFoundResponse({
    description:
      'Redirect to Google, or to /signin?error=google when Google sign-in is not configured',
  })
  @ApiTooManyRequestsResponse({
    description: 'Too many requests',
  })
  async googleStart(
    @Query('returnTo') returnTo: unknown,
    @Res() response: Response,
  ): Promise<void> {
    const result = await this.googleAuthService.start(returnTo);

    if (!result.configured) {
      response.redirect(HttpStatus.FOUND, GOOGLE_FAILURE_REDIRECT);
      return;
    }

    response.cookie(
      GOOGLE_STATE_COOKIE_NAME,
      result.stateCookie,
      this.authCookieOptionsProvider.getGoogleStateSetOptions(),
    );
    response.redirect(HttpStatus.FOUND, result.authorizationUrl);
  }

  @Get('google/callback')
  @UseGuards(ThrottlerGuard)
  @UseFilters(GoogleThrottleRedirectFilter)
  @Throttle(AUTH_RATE_LIMIT)
  @ApiOperation({ summary: 'Google OAuth callback (redirects into the SPA)' })
  @ApiFoundResponse({
    description:
      'Sets the session cookie and redirects to /signin/google/complete, or to /signin?error=google on any failure',
  })
  @ApiTooManyRequestsResponse({
    description: 'Too many requests',
  })
  async googleCallback(
    @Query('code') code: unknown,
    @Query('state') state: unknown,
    @Query('error') error: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const cookies = request.cookies as Record<string, unknown> | undefined;

    response.clearCookie(
      GOOGLE_STATE_COOKIE_NAME,
      this.authCookieOptionsProvider.getGoogleStateClearOptions(),
    );

    let result: GoogleCallbackResult;
    try {
      result = await this.googleAuthService.complete({
        code,
        state,
        error,
        stateCookie: cookies?.[GOOGLE_STATE_COOKIE_NAME],
      });
    } catch (error: unknown) {
      // Name only: messages (e.g. Mongo duplicate keys) can contain the email.
      this.logger.warn(
        `Google sign-in failed: unexpected_error (${error instanceof Error ? error.name : 'non_error'})`,
      );
      response.redirect(HttpStatus.FOUND, GOOGLE_FAILURE_REDIRECT);
      return;
    }

    if (!result.ok) {
      response.redirect(HttpStatus.FOUND, GOOGLE_FAILURE_REDIRECT);
      return;
    }

    response.cookie(
      AUTH_COOKIE_NAME,
      result.accessToken,
      this.authCookieOptionsProvider.getSetOptions(),
    );
    response.redirect(
      HttpStatus.FOUND,
      `${GOOGLE_COMPLETE_REDIRECT}?returnTo=${encodeURIComponent(result.returnTo)}`,
    );
  }

  @Post('signout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Sign out a host' })
  @ApiNoContentResponse({
    description: 'Sign-out successful',
  })
  signout(@Res({ passthrough: true }) response: Response): void {
    response.clearCookie(
      AUTH_COOKIE_NAME,
      this.authCookieOptionsProvider.getClearOptions(),
    );
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Get current authenticated host' })
  @ApiOkResponse({
    description: 'Current host information',
    type: HostResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Not authenticated',
  })
  async getCurrentHost(
    @CurrentHostId() hostId: string,
  ): Promise<HostResponseDto> {
    return this.hostsService.getResponseById(hostId);
  }
}
