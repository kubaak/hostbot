import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GuestDto, PublicGuestSubmissionDto } from './guest.dto';

const valid = {
  surname: ' Smith ',
  givenNames: ' Jane ',
  dateOfBirth: '1990-02-28',
  citizenshipCode: 'USA',
  purposeCode: '10',
  documentNumber: ' ID123 ',
  permanentHomeAddress: ' Home address ',
  hasPermanentResidenceInCzechRepublic: false,
};

describe('Guest input validation', () => {
  it('trims required text and allows an omitted visa', async () => {
    const dto = plainToInstance(GuestDto, valid);
    expect(await validate(dto)).toEqual([]);
    expect(dto.surname).toBe('Smith');
    expect(dto.documentNumber).toBe('ID123');
    expect(dto.permanentHomeAddress).toBe('Home address');
  });

  it.each(['', '   '])(
    'drops a blank visa (%j) instead of storing an empty string',
    async (visaNumber) => {
      const dto = plainToInstance(GuestDto, { ...valid, visaNumber });
      expect(await validate(dto)).toEqual([]);
      expect(dto.visaNumber).toBeUndefined();
    },
  );

  it.each(['usa', 'XXX', 'US', 'PRI'])(
    'rejects %j as a citizenship code outside the supported list',
    async (citizenshipCode) => {
      const errors = await validate(
        plainToInstance(GuestDto, { ...valid, citizenshipCode }),
      );
      expect(errors.map((error) => error.property)).toEqual([
        'citizenshipCode',
      ]);
    },
  );

  it.each(['08', '1', 'A1', 10])(
    'rejects %j as a purpose code outside the supported list',
    async (purposeCode) => {
      const errors = await validate(
        plainToInstance(GuestDto, { ...valid, purposeCode }),
      );
      expect(errors.map((error) => error.property)).toEqual(['purposeCode']);
    },
  );

  it('requires a purpose code only without Czech permanent residence', async () => {
    const withoutPurpose = { ...valid, purposeCode: undefined };
    const errors = await validate(plainToInstance(GuestDto, withoutPurpose));
    expect(errors.map((error) => error.property)).toEqual(['purposeCode']);
    expect(
      await validate(
        plainToInstance(GuestDto, {
          ...withoutPurpose,
          hasPermanentResidenceInCzechRepublic: true,
        }),
      ),
    ).toEqual([]);
  });

  it.each(['2026-W29-3', '2026-196', '2026-07-15', '2026-02-30T00:00:00Z'])(
    'rejects %j as an expectedUpdatedAt precondition',
    async (expectedUpdatedAt) => {
      const errors = await validate(
        plainToInstance(GuestDto, { ...valid, expectedUpdatedAt }),
      );
      expect(errors.map((error) => error.property)).toContain(
        'expectedUpdatedAt',
      );
    },
  );

  it.each(['2026-07-15T14:00:00.000Z', '2026-07-15T16:00:00+02:00', null])(
    'accepts %j as an expectedUpdatedAt precondition',
    async (expectedUpdatedAt) => {
      expect(
        await validate(
          plainToInstance(GuestDto, { ...valid, expectedUpdatedAt }),
        ),
      ).toEqual([]);
    },
  );

  const publicValid = { ...valid, guestId: 'a'.repeat(24) };

  const fieldLimits = [
    ['surname', 100],
    ['givenNames', 150],
    ['documentNumber', 100],
    ['permanentHomeAddress', 500],
  ] as const;
  // Both actors share the limits of the GuestDetails schema, so input it
  // would reject is a 400 instead of a failed save (500).
  const dtos = [
    ['host', GuestDto, valid],
    ['public', PublicGuestSubmissionDto, publicValid],
  ] as const;

  it.each(
    dtos.flatMap(([actor, type, base]) =>
      fieldLimits.map(
        ([field, max]) => [actor, field, max, type, base] as const,
      ),
    ),
  )(
    'rejects blank and overlong %s %s before persistence',
    async (_actor, field, max, type, base) => {
      for (const value of ['   ', 'x'.repeat(max + 1)]) {
        const errors = await validate(
          plainToInstance(type, { ...base, [field]: value }),
        );
        expect(errors.map((error) => error.property)).toContain(field);
      }
      expect(
        await validate(
          plainToInstance(type, { ...base, [field]: 'x'.repeat(max) }),
        ),
      ).toEqual([]);
    },
  );

  it.each([undefined, null, '2026-07-15T14:00:00.000Z'])(
    'accepts expectedUpdatedAt %j',
    async (expectedUpdatedAt) => {
      expect(
        await validate(
          plainToInstance(GuestDto, { ...valid, expectedUpdatedAt }),
          {
            whitelist: true,
            forbidNonWhitelisted: true,
          },
        ),
      ).toEqual([]);
    },
  );

  it('rejects a malformed expectedUpdatedAt', async () => {
    const errors = await validate(
      plainToInstance(GuestDto, { ...valid, expectedUpdatedAt: 'yesterday' }),
    );
    expect(errors.map((error) => error.property)).toContain(
      'expectedUpdatedAt',
    );
  });

  it('rejects an overlong visa and requires a public registration identity', async () => {
    expect(
      (
        await validate(
          plainToInstance(GuestDto, { ...valid, visaNumber: 'x'.repeat(101) }),
        )
      ).map((error) => error.property),
    ).toContain('visaNumber');
    expect(
      (await validate(plainToInstance(PublicGuestSubmissionDto, valid))).map(
        (error) => error.property,
      ),
    ).toContain('guestId');
    expect(
      await validate(
        plainToInstance(PublicGuestSubmissionDto, {
          ...valid,
          guestId: 'a'.repeat(24),
        }),
      ),
    ).toEqual([]);
  });
});
