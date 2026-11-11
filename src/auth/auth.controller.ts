import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import { AuthCookieOptionsProvider } from './auth-cookie-options.provider';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentHostId } from './decorators/current-host.decorator';
import { AUTH_COOKIE_NAME } from './auth.constants';

import { SignInResponseDto } from './dto/signin-response.dto';
import { HostResponseDto } from '../hosts/dto/host-response.dto';
import { HostsService } from '../hosts/hosts.service';
import { SignUpDto } from './dto/signup.dto';
import { SignInDto } from './dto/signin.dto';
import { AUTH_RATE_LIMIT } from '../common/throttling/rate-limit.constants';

@ApiTags('authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authCookieOptionsProvider: AuthCookieOptionsProvider,
    private readonly hostsService: HostsService,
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
