import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';

import { GuestRegistrationService } from '../src/bookings/services/guest-registration.service';
import { clearTestDatabase, createE2eApp } from './e2e-app';
import {
  createBookingWithGuestToken,
  GUEST_DETAILS,
} from './guest-registration-fixtures';

/**
 * Whether a guest's write through their guest link was a submission or a
 * correction. Internal signal for the guest registration notification; the HTTP
 * response does not carry it.
 */
describe('Guest registration write outcome (e2e)', () => {
  let app: INestApplication<Server>;

  beforeAll(async () => {
    app = await createE2eApp();
  });

  beforeEach(async () => {
    await clearTestDatabase(app);
  });

  afterAll(async () => {
    await clearTestDatabase(app);
    await app.close();
  });

  it('reports the first write as a submission and a later write as a correction', async () => {
    const { guestId, rawGuestToken } = await createBookingWithGuestToken(
      app,
      'write-outcome@hostomat.test',
    );
    const service = app.get(GuestRegistrationService);
    const dto = { ...GUEST_DETAILS, guestId };

    const first = await service.writeRegistrationWithOutcome(
      rawGuestToken,
      dto,
    );
    expect(first.outcome).toBe('submission');

    const second = await service.writeRegistrationWithOutcome(rawGuestToken, {
      ...dto,
      surname: 'Corrected',
    });
    expect(second.outcome).toBe('correction');
    expect(second.registration.details?.surname).toBe('Corrected');
  });
});
