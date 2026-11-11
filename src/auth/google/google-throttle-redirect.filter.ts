import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { GOOGLE_FAILURE_REDIRECT } from '../auth.constants';

/**
 * The Google routes are top-level browser navigations, so a throttled request
 * gets the same failure redirect as every other Google failure, not JSON.
 */
@Catch(ThrottlerException)
export class GoogleThrottleRedirectFilter implements ExceptionFilter {
  catch(_exception: ThrottlerException, host: ArgumentsHost): void {
    host
      .switchToHttp()
      .getResponse<Response>()
      .redirect(HttpStatus.FOUND, GOOGLE_FAILURE_REDIRECT);
  }
}
