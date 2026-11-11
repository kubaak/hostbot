import type { ArgumentsHost } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { GoogleThrottleRedirectFilter } from './google-throttle-redirect.filter';

describe('GoogleThrottleRedirectFilter', () => {
  it('redirects a throttled request to the failure page', () => {
    const redirect = jest.fn();
    const host = {
      switchToHttp: () => ({ getResponse: () => ({ redirect }) }),
    } as unknown as ArgumentsHost;

    new GoogleThrottleRedirectFilter().catch(new ThrottlerException(), host);

    expect(redirect).toHaveBeenCalledWith(302, '/signin?error=google');
  });

  it('only catches ThrottlerException, so other errors keep their handling', () => {
    expect(
      Reflect.getMetadata(
        '__filterCatchExceptions__',
        GoogleThrottleRedirectFilter,
      ),
    ).toEqual([ThrottlerException]);
    expect(new BadRequestException()).not.toBeInstanceOf(ThrottlerException);
  });
});
