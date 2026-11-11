import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoServerError } from 'mongodb';
import { HostsService } from './hosts.service';
import { Host } from './schemas/host.schema';

type Doc = {
  _id: string;
  email: string;
  isActive: boolean;
  googleSub?: string;
};

const chain = <T>(value: T) => ({
  select: jest.fn().mockReturnThis(),
  exec: jest.fn().mockResolvedValue(value),
});

describe('HostsService.findOrCreateFromGoogle', () => {
  let service: HostsService;
  let model: {
    findOne: jest.Mock;
    findById: jest.Mock;
    updateOne: jest.Mock;
    create: jest.Mock;
  };

  const input = {
    googleSub: 'sub-1',
    email: '  Host@Example.COM ',
    displayName: ' Host Name ',
    emailAuthoritative: true,
  };
  const doc = (overrides: Partial<Doc> = {}): Doc => ({
    _id: 'id1',
    email: 'host@example.com',
    isActive: true,
    ...overrides,
  });

  /** findOne answers by query shape: googleSub lookup vs email lookup. */
  function mockLookups(bySub: Doc | null, byEmail: Doc | null) {
    model.findOne.mockImplementation((query: Record<string, unknown>) =>
      chain('googleSub' in query ? bySub : byEmail),
    );
  }

  beforeEach(async () => {
    model = {
      findOne: jest.fn(),
      findById: jest.fn(),
      updateOne: jest.fn().mockReturnValue(chain({ modifiedCount: 1 })),
      create: jest.fn(),
    };
    const module = await Test.createTestingModule({
      providers: [
        HostsService,
        { provide: getModelToken(Host.name), useValue: model },
      ],
    }).compile();
    service = module.get(HostsService);
  });

  it('returns the host already linked to the googleSub', async () => {
    const existing = doc({ googleSub: 'sub-1' });
    mockLookups(existing, null);

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'ok',
      host: existing,
    });
    expect(model.updateOne).not.toHaveBeenCalled();
    expect(model.create).not.toHaveBeenCalled();
  });

  it('rejects an inactive host found by googleSub', async () => {
    mockLookups(doc({ googleSub: 'sub-1', isActive: false }), null);

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'inactive',
    });
  });

  it('links an existing host by normalized email atomically', async () => {
    mockLookups(null, doc());
    const linked = doc({ googleSub: 'sub-1' });
    model.findById.mockReturnValue(chain(linked));

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'ok',
      host: linked,
    });
    expect(model.findOne).toHaveBeenCalledWith({ email: 'host@example.com' });
    expect(model.updateOne).toHaveBeenCalledWith(
      {
        _id: 'id1',
        email: 'host@example.com',
        isActive: true,
        googleSub: { $exists: false },
      },
      {
        $set: { googleSub: 'sub-1' },
        $unset: { passwordHash: 1 },
        $inc: { sessionVersion: 1 },
      },
    );
  });

  it('does not link when the filtered update matches nothing (deactivated in between)', async () => {
    mockLookups(null, doc());
    model.updateOne.mockReturnValue(chain({ modifiedCount: 0 }));
    model.findById.mockReturnValue(chain(doc({ isActive: false })));

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'inactive',
    });
  });

  it('conflicts when the filtered update matches nothing and the host is unlinked', async () => {
    mockLookups(null, doc());
    model.updateOne.mockReturnValue(chain({ modifiedCount: 0 }));
    model.findById.mockReturnValue(chain(doc()));

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'conflict',
    });
  });

  it('does not link a non-authoritative email and leaves the host untouched', async () => {
    mockLookups(null, doc());

    await expect(
      service.findOrCreateFromGoogle({ ...input, emailAuthoritative: false }),
    ).resolves.toEqual({ status: 'email_not_authoritative' });
    expect(model.updateOne).not.toHaveBeenCalled();
    expect(model.create).not.toHaveBeenCalled();
  });

  it('still signs in an already-linked host when the email is not authoritative', async () => {
    const existing = doc({ googleSub: 'sub-1' });
    mockLookups(existing, null);

    await expect(
      service.findOrCreateFromGoogle({ ...input, emailAuthoritative: false }),
    ).resolves.toEqual({ status: 'ok', host: existing });
  });

  it('still creates a new host for a non-authoritative email', async () => {
    mockLookups(null, null);
    const created = doc({ googleSub: 'sub-1' });
    model.create.mockResolvedValue(created);

    await expect(
      service.findOrCreateFromGoogle({ ...input, emailAuthoritative: false }),
    ).resolves.toEqual({ status: 'ok', host: created });
  });

  it('conflicts when a concurrent link set a different googleSub', async () => {
    mockLookups(null, doc());
    model.findById.mockReturnValue(chain(doc({ googleSub: 'other' })));

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'conflict',
    });
  });

  it('conflicts when the email host has a different googleSub', async () => {
    mockLookups(null, doc({ googleSub: 'other' }));

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'conflict',
    });
    expect(model.updateOne).not.toHaveBeenCalled();
  });

  it('rejects an inactive host found by email without linking', async () => {
    mockLookups(null, doc({ isActive: false }));

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'inactive',
    });
    expect(model.updateOne).not.toHaveBeenCalled();
  });

  it('creates a password-less host with a truncated display name', async () => {
    mockLookups(null, null);
    const created = doc({ googleSub: 'sub-1' });
    model.create.mockResolvedValue(created);

    await expect(
      service.findOrCreateFromGoogle({
        ...input,
        displayName: 'x'.repeat(300),
      }),
    ).resolves.toEqual({ status: 'ok', host: created });

    const [arg] = model.create.mock.calls[0] as [Record<string, unknown>];
    expect(arg).toEqual({
      email: 'host@example.com',
      displayName: 'x'.repeat(200),
      googleSub: 'sub-1',
      isActive: true,
    });
    expect(arg).not.toHaveProperty('passwordHash');
  });

  it('retries the lookup once after a duplicate-key race', async () => {
    const winner = doc({ googleSub: 'sub-1' });
    let lookups = 0;
    model.findOne.mockImplementation((query: Record<string, unknown>) => {
      if ('googleSub' in query) {
        lookups++;
        return chain(lookups > 1 ? winner : null);
      }
      return chain(null);
    });
    model.create.mockRejectedValue(
      new MongoServerError({ message: 'dup', code: 11000 }),
    );

    await expect(service.findOrCreateFromGoogle(input)).resolves.toEqual({
      status: 'ok',
      host: winner,
    });
    expect(model.create).toHaveBeenCalledTimes(1);
  });

  it('gives up after a second duplicate-key error', async () => {
    mockLookups(null, null);
    model.create.mockRejectedValue(
      new MongoServerError({ message: 'dup', code: 11000 }),
    );

    await expect(service.findOrCreateFromGoogle(input)).rejects.toBeInstanceOf(
      MongoServerError,
    );
    expect(model.create).toHaveBeenCalledTimes(2);
  });
});
